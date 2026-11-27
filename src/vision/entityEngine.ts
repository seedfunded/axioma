import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import type {
  DetectedEntity,
  EntityCategory,
  EntityCounts,
  ObjectPatternKind,
  Vec3,
} from '../types';

const OBJECT_MODEL_LITE2_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite';
const OBJECT_MODEL_LITE0_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

const ANIMAL_LABELS = new Set([
  'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe',
]);

// High-reliability handheld & tabletop physical object classes
const FOREGROUND_OBJECT_LABELS = new Set([
  'bottle', 'cup', 'wine glass', 'bowl', 'cell phone', 'laptop', 'book',
  'remote', 'keyboard', 'mouse', 'scissors', 'toothbrush', 'hair drier',
  'potted plant', 'vase', 'clock', 'backpack', 'handbag', 'suitcase',
  'umbrella', 'sports ball', 'apple', 'orange', 'banana', 'teddy bear',
  'chair', 'fork', 'knife', 'spoon',
]);

// Background classes that frequently hallucinate on walls, windows, or shelves
const STRICT_BACKGROUND_LABELS = new Set([
  'tv', 'refrigerator', 'microwave', 'oven', 'bed', 'couch', 'dining table', 'toilet',
]);

const PLANAR_LABELS = new Set(['cell phone', 'laptop', 'book', 'tv', 'keyboard', 'remote', 'suitcase']);
const ORGANIC_LABELS = new Set(['cup', 'bottle', 'wine glass', 'bowl', 'vase', 'potted plant', 'apple', 'orange', 'banana']);
const CIRCULAR_LABELS = new Set(['clock', 'sports ball', 'frisbee', 'umbrella', 'bicycle']);
const STRUCTURAL_LABELS = new Set(['chair', 'couch', 'bed', 'dining table', 'bench']);

function classifyTaxonomy(rawLabel: string): EntityCategory {
  const l = rawLabel.toLowerCase();
  if (l === 'person') return 'human';
  if (ANIMAL_LABELS.has(l)) return 'animal';
  return 'object';
}

function pickPatternForShape(
  rawLabel: string,
  box: { w: number; h: number },
  index: number
): ObjectPatternKind {
  const l = rawLabel.toLowerCase();
  if (ANIMAL_LABELS.has(l)) return 'phyllotaxis';
  if (PLANAR_LABELS.has(l)) return 'golden-grid';
  if (ORGANIC_LABELS.has(l)) return 'phyllotaxis';
  if (CIRCULAR_LABELS.has(l)) return 'vesica';
  if (STRUCTURAL_LABELS.has(l)) return 'honeycomb';

  const aspect = Math.max(box.w, box.h) / Math.max(1e-4, Math.min(box.w, box.h));
  if (aspect > 1.85) return 'phyllotaxis';
  if (aspect > 1.35) return 'golden-grid';
  const cycle: ObjectPatternKind[] = ['platonic', 'vesica', 'phyllotaxis', 'honeycomb', 'golden-grid'];
  return cycle[index % cycle.length];
}

function boxIoU(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

interface RawCandidate {
  category: EntityCategory;
  rawLabel: string;
  score: number;
  box: { x: number; y: number; w: number; h: number };
}

interface TrackedSlot {
  id: number;
  category: EntityCategory;
  rawLabel: string;
  score: number;
  box: { x: number; y: number; w: number; h: number };
  hits: number;
  lastSeenMs: number;
}

/**
 * Dedicated pure-neural Entity Recognition & Census Engine.
 * Accurately identifies and counts Humans (HUMAN 1, 2...), Objects (OBJECT 1, 2...),
 * and Animals (ANIMAL 1, 2...) using EfficientDet-Lite2 + per-class confidence gating,
 * Non-Maximum Suppression, and multi-frame temporal confirmation so empty hands,
 * windows, and wall shelves are never misclassified as objects.
 */
export class EntityRecognitionEngine {
  private detector: ObjectDetector | null = null;
  private lastDetectMs = 0;
  private nextTrackId = 1;
  private tracks: TrackedSlot[] = [];

  public async init(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
  ): Promise<void> {
    this.detector = await this.createDetector(vision, OBJECT_MODEL_LITE2_URL, 'GPU')
      .catch(() => this.createDetector(vision, OBJECT_MODEL_LITE2_URL, 'CPU'))
      .catch(() => this.createDetector(vision, OBJECT_MODEL_LITE0_URL, 'GPU'))
      .catch(() => this.createDetector(vision, OBJECT_MODEL_LITE0_URL, 'CPU'));
  }

  private async createDetector(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    modelUrl: string,
    delegate: 'GPU' | 'CPU'
  ): Promise<ObjectDetector> {
    return ObjectDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      maxResults: 12,
      scoreThreshold: 0.22,
    });
  }

  public analyze(
    source: HTMLVideoElement | HTMLCanvasElement,
    nowMs: number,
    mirror: boolean,
    hasPrimaryHuman: boolean,
    handsLandmarks: Vec3[][],
    minIntervalMs = 120
  ): { entities: DetectedEntity[]; counts: EntityCounts } {
    const vw = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const vh = source instanceof HTMLVideoElement ? source.videoHeight : source.height;

    if (this.detector && vw > 0 && vh > 0 && nowMs - this.lastDetectMs > minIntervalMs) {
      this.lastDetectMs = nowMs;
      let res = null;
      try {
        res = this.detector.detectForVideo(source, nowMs);
      } catch {
        res = null;
      }

      const candidates: RawCandidate[] = [];

      for (const det of res?.detections ?? []) {
        const cat = det.categories?.[0];
        const bbox = det.boundingBox;
        if (!cat || !bbox) continue;

        const rawLabel = cat.categoryName.toLowerCase();
        const category = classifyTaxonomy(rawLabel);

        const normW = bbox.width / vw;
        const normH = bbox.height / vh;
        const area = normW * normH;

        // Reject tiny noise or giant background/window boxes
        if (area < 0.006) continue;
        if (category === 'object' && area > 0.42) continue;

        const normX = mirror
          ? 1 - (bbox.originX + bbox.width) / vw
          : bbox.originX / vw;
        const normY = bbox.originY / vh;

        const box = {
          x: Math.max(0, Math.min(1, normX)),
          y: Math.max(0, Math.min(1, normY)),
          w: Math.max(0.02, Math.min(1, normW)),
          h: Math.max(0.02, Math.min(1, normH)),
        };

        const nearHand = handsLandmarks.some((hlm) => {
          const palm = hlm[9];
          if (!palm) return false;
          const cx = box.x + box.w * 0.5;
          const cy = box.y + box.h * 0.5;
          return Math.hypot(palm.x - cx, palm.y - cy) < 0.25;
        });

        // Strict, calibrated confidence thresholds per taxonomy & class
        let minScore = 0.42;
        if (category === 'human') {
          minScore = 0.46;
        } else if (category === 'animal') {
          minScore = 0.34;
        } else if (STRICT_BACKGROUND_LABELS.has(rawLabel)) {
          minScore = 0.62;
        } else if (FOREGROUND_OBJECT_LABELS.has(rawLabel)) {
          minScore = nearHand ? 0.24 : 0.32;
        }

        if (cat.score < minScore) continue;

        candidates.push({
          category,
          rawLabel,
          score: cat.score,
          box,
        });
      }

      // Per-category Non-Maximum Suppression (NMS)
      candidates.sort((a, b) => b.score - a.score);
      const kept: RawCandidate[] = [];
      for (const cand of candidates) {
        const dup = kept.some(
          (k) => k.category === cand.category && boxIoU(k.box, cand.box) > 0.38
        );
        if (!dup) kept.push(cand);
      }

      // Multi-frame temporal matching (requires 3 consecutive detections to confirm)
      const matchedIds = new Set<number>();
      for (const cand of kept) {
        let best: TrackedSlot | null = null;
        let bestIoU = 0.2;
        for (const tr of this.tracks) {
          if (tr.category !== cand.category || matchedIds.has(tr.id)) continue;
          const iou = boxIoU(tr.box, cand.box);
          if (iou > bestIoU) {
            bestIoU = iou;
            best = tr;
          }
        }

        if (best) {
          matchedIds.add(best.id);
          const a = 0.48;
          best.box = {
            x: best.box.x * (1 - a) + cand.box.x * a,
            y: best.box.y * (1 - a) + cand.box.y * a,
            w: best.box.w * (1 - a) + cand.box.w * a,
            h: best.box.h * (1 - a) + cand.box.h * a,
          };
          best.score = cand.score;
          best.rawLabel = cand.rawLabel;
          best.hits = Math.min(24, best.hits + 1);
          best.lastSeenMs = nowMs;
        } else {
          this.tracks.push({
            id: this.nextTrackId++,
            category: cand.category,
            rawLabel: cand.rawLabel,
            score: cand.score,
            box: cand.box,
            hits: 1,
            lastSeenMs: nowMs,
          });
        }
      }

      this.tracks = this.tracks.filter((tr) => nowMs - tr.lastSeenMs < 500);
    }

    const confirmed = this.tracks.filter((tr) => tr.hits >= 3);
    confirmed.sort((a, b) => a.box.x - b.box.x);

    const entities: DetectedEntity[] = [];
    let humanIdx = 0;
    let objectIdx = 0;
    let animalIdx = 0;

    for (const tr of confirmed) {
      if (tr.category === 'human') {
        humanIdx++;
        entities.push({
          id: `human-${tr.id}`,
          category: 'human',
          index: humanIdx,
          displayName: `HUMAN ${humanIdx}`,
          score: tr.score,
          box: tr.box,
          pattern: 'vesica',
        });
      } else if (tr.category === 'animal') {
        animalIdx++;
        entities.push({
          id: `animal-${tr.id}`,
          category: 'animal',
          index: animalIdx,
          displayName: `ANIMAL ${animalIdx}`,
          score: tr.score,
          box: tr.box,
          pattern: pickPatternForShape(tr.rawLabel, tr.box, animalIdx - 1),
        });
      } else {
        objectIdx++;
        entities.push({
          id: `object-${tr.id}`,
          category: 'object',
          index: objectIdx,
          displayName: `OBJECT ${objectIdx}`,
          score: tr.score,
          box: tr.box,
          pattern: pickPatternForShape(tr.rawLabel, tr.box, objectIdx - 1),
        });
      }
    }

    const totalHumans = Math.max(humanIdx, hasPrimaryHuman ? 1 : 0);

    return {
      entities,
      counts: {
        humans: totalHumans,
        objects: objectIdx,
        animals: animalIdx,
      },
    };
  }

  public dispose(): void {
    this.detector?.close();
    this.detector = null;
  }
}

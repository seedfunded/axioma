import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  ObjectDetector,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import type {
  DetectedEntity,
  EntityCategory,
  EntityCounts,
  ObjectPatternKind,
  Vec3,
} from '../types';
import { SalientHeldObjectDetector } from './salientObject';

export interface VisionFrameResult {
  faceLandmarks?: Vec3[];
  faceMatrix?: Float32Array | number[];
  blendshapes: Record<string, number>;
  tongueChromaScore: number;
  handsLandmarks: Vec3[][];
  handedness: string[];
  poseLandmarks?: Vec3[];
  entities: DetectedEntity[];
  counts: EntityCounts;
}

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const OBJECT_MODEL_LITE2_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite';
const OBJECT_MODEL_LITE0_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

const ANIMAL_LABELS = new Set([
  'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe',
]);

// Wall/background classes that frequently fire false positives on shelves/frames
const HIGH_FP_WALL_LABELS = new Set(['tv', 'refrigerator', 'microwave', 'oven']);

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
  if (aspect > 1.85) return 'phyllotaxis'; // tall bottle / flask
  if (aspect > 1.35) return 'golden-grid'; // rectangular phone / book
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

function smoothLandmarks(prev: Vec3[] | undefined, next: Vec3[], alpha = 0.58): Vec3[] {
  if (!prev || prev.length !== next.length) return next;
  return next.map((p, i) => ({
    x: prev[i].x * (1 - alpha) + p.x * alpha,
    y: prev[i].y * (1 - alpha) + p.y * alpha,
    z: prev[i].z * (1 - alpha) + p.z * alpha,
  }));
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

export class VisionTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private poseLandmarker: PoseLandmarker | null = null;
  private objectDetector: ObjectDetector | null = null;
  private readonly salientDetector = new SalientHeldObjectDetector();

  private lastVideoTime = -1;
  private lastObjectDetectMs = 0;
  private ready = false;

  private prevFace: Vec3[] | undefined;
  private prevPose: Vec3[] | undefined;
  private prevHands: Vec3[][] = [];

  private nextTrackId = 1;
  private tracks: TrackedSlot[] = [];

  public async init(onProgress?: (msg: string) => void): Promise<void> {
    if (this.ready) return;

    onProgress?.('Loading WebAssembly vision runtime…');
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

    onProgress?.('Calibrating facial geometry & oral/tongue analyzer…');
    this.faceLandmarker = await this.createFaceLandmarker(vision, 'GPU').catch(
      () => this.createFaceLandmarker(vision, 'CPU')
    );

    onProgress?.('Calibrating hand kinematics (21 joints × 2)…');
    this.handLandmarker = await this.createHandLandmarker(vision, 'GPU').catch(
      () => this.createHandLandmarker(vision, 'CPU')
    );

    onProgress?.('Calibrating upper-body & arm geometry…');
    this.poseLandmarker = await this.createPoseLandmarker(vision, 'GPU').catch(
      () => this.createPoseLandmarker(vision, 'CPU')
    );

    onProgress?.('Calibrating hybrid multi-entity analyzer…');
    this.objectDetector = await this.createObjectDetector(
      vision,
      OBJECT_MODEL_LITE2_URL,
      'GPU'
    )
      .catch(() => this.createObjectDetector(vision, OBJECT_MODEL_LITE2_URL, 'CPU'))
      .catch(() => this.createObjectDetector(vision, OBJECT_MODEL_LITE0_URL, 'GPU'))
      .catch(() => this.createObjectDetector(vision, OBJECT_MODEL_LITE0_URL, 'CPU'));

    this.ready = true;
    onProgress?.('All optical sensors calibrated.');
  }

  private async createFaceLandmarker(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    delegate: 'GPU' | 'CPU'
  ): Promise<FaceLandmarker> {
    return FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  }

  private async createHandLandmarker(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    delegate: 'GPU' | 'CPU'
  ): Promise<HandLandmarker> {
    return HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  }

  private async createPoseLandmarker(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    delegate: 'GPU' | 'CPU'
  ): Promise<PoseLandmarker> {
    return PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  }

  private async createObjectDetector(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    modelUrl: string,
    delegate: 'GPU' | 'CPU'
  ): Promise<ObjectDetector> {
    return ObjectDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      maxResults: 12,
      scoreThreshold: 0.16,
    });
  }

  public detect(
    video: HTMLVideoElement,
    nowMs: number,
    mirror: boolean,
    detectEntities: boolean
  ): VisionFrameResult | null {
    if (!this.ready || !this.faceLandmarker || !this.handLandmarker) return null;
    if (video.readyState < 2 || video.videoWidth === 0) return null;
    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;

    const mapPoint = (p: Vec3): Vec3 => ({
      x: mirror ? 1 - p.x : p.x,
      y: p.y,
      z: p.z,
    });

    const faceRes = this.faceLandmarker.detectForVideo(video, nowMs);
    const handRes = this.handLandmarker.detectForVideo(video, nowMs);
    const poseRes = this.poseLandmarker?.detectForVideo(video, nowMs);

    const rawFace = faceRes.faceLandmarks?.[0]?.map(mapPoint);
    const faceLandmarks = rawFace ? smoothLandmarks(this.prevFace, rawFace, 0.62) : undefined;
    this.prevFace = faceLandmarks;

    const faceMatrix = faceRes.facialTransformationMatrixes?.[0]?.data;

    const blendshapes: Record<string, number> = {};
    const cats = faceRes.faceBlendshapes?.[0]?.categories ?? [];
    for (const c of cats) {
      blendshapes[c.categoryName] = c.score;
    }

    // Measure oral/tongue chroma whenever mouth is open
    let tongueChromaScore = 0;
    let faceBounds: { x: number; y: number; w: number; h: number } | null = null;
    if (faceLandmarks && faceLandmarks.length > 400) {
      let minX = 1; let maxX = 0; let minY = 1; let maxY = 0;
      for (const p of faceLandmarks) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      faceBounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };

      const jawOpen = blendshapes['jawOpen'] ?? 0;
      if (jawOpen > 0.22) {
        tongueChromaScore = this.salientDetector.measureTonguePresence(
          video,
          mirror,
          faceLandmarks[13],
          faceLandmarks[14],
          faceLandmarks[78],
          faceLandmarks[308]
        );
      }
    }

    const rawHands = (handRes.landmarks ?? []).map((hand) => hand.map(mapPoint));
    const handsLandmarks = rawHands.map((h, i) =>
      smoothLandmarks(this.prevHands[i], h, 0.68)
    );
    this.prevHands = handsLandmarks;

    const handedness = (handRes.handednesses ?? []).map((h) => {
      const name = h[0]?.categoryName ?? 'Hand';
      if (!mirror) return name;
      return name === 'Left' ? 'Right' : name === 'Right' ? 'Left' : name;
    });

    const rawPose = poseRes?.landmarks?.[0]?.map(mapPoint);
    const poseLandmarks = rawPose ? smoothLandmarks(this.prevPose, rawPose, 0.56) : undefined;
    this.prevPose = poseLandmarks;

    // Hybrid Dual-Engine Entity Detection (Neural EfficientDet-Lite2 + Held-Object Foreground Segmenter)
    if (detectEntities && this.objectDetector && nowMs - this.lastObjectDetectMs > 115) {
      this.lastObjectDetectMs = nowMs;
      const objRes = this.objectDetector.detectForVideo(video, nowMs);
      const vw = video.videoWidth;
      const vh = video.videoHeight;

      const rawCandidates: RawCandidate[] = [];
      for (const det of objRes.detections ?? []) {
        const cat = det.categories?.[0];
        const bbox = det.boundingBox;
        if (!cat || !bbox) continue;

        const rawLabel = cat.categoryName.toLowerCase();
        const category = classifyTaxonomy(rawLabel);

        const normW = bbox.width / vw;
        const normH = bbox.height / vh;
        const area = normW * normH;
        if (area < 0.005 || (category === 'object' && area > 0.65)) continue;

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
          return Math.hypot(palm.x - cx, palm.y - cy) < 0.28;
        });

        // Smart per-class thresholds:
        // - Suppress wall/shelf "tv/refrigerator" ghosts unless very confident (>= 0.55)
        // - Catch held objects (bottles, flasks, phones at any angle) reliably (>= 0.17)
        // - Catch room objects & animals cleanly (>= 0.28)
        let minScore = 0.28;
        if (category === 'human') minScore = 0.42;
        else if (category === 'animal') minScore = 0.30;
        else if (HIGH_FP_WALL_LABELS.has(rawLabel)) minScore = nearHand ? 0.38 : 0.55;
        else if (nearHand) minScore = 0.17;

        if (cat.score < minScore) continue;

        rawCandidates.push({
          category,
          rawLabel,
          score: cat.score,
          box,
        });
      }

      // Engine B: Held-object foreground contour fallback for ANY unrecognized held item
      const existingObjBoxes = rawCandidates
        .filter((c) => c.category === 'object')
        .map((c) => c.box);
      const heldBoxes = this.salientDetector.detectHeldObjects(
        video,
        mirror,
        handsLandmarks,
        existingObjBoxes,
        faceBounds
      );
      for (const hb of heldBoxes) {
        rawCandidates.push({
          category: 'object',
          rawLabel: 'held-object',
          score: 0.62,
          box: hb,
        });
      }

      // Non-Maximum Suppression (NMS)
      rawCandidates.sort((a, b) => b.score - a.score);
      const kept: RawCandidate[] = [];
      for (const cand of rawCandidates) {
        const overlaps = kept.some(
          (k) => k.category === cand.category && boxIoU(k.box, cand.box) > 0.38
        );
        if (!overlaps) kept.push(cand);
      }

      // Persistent tracking (2-hit confirmation eliminates single-frame ghosts)
      const matchedTrackIds = new Set<number>();
      for (const cand of kept) {
        let bestTrack: TrackedSlot | null = null;
        let bestIoU = 0.18;
        for (const tr of this.tracks) {
          if (tr.category !== cand.category || matchedTrackIds.has(tr.id)) continue;
          const iou = boxIoU(tr.box, cand.box);
          if (iou > bestIoU) {
            bestIoU = iou;
            bestTrack = tr;
          }
        }

        if (bestTrack) {
          matchedTrackIds.add(bestTrack.id);
          const a = 0.5;
          bestTrack.box = {
            x: bestTrack.box.x * (1 - a) + cand.box.x * a,
            y: bestTrack.box.y * (1 - a) + cand.box.y * a,
            w: bestTrack.box.w * (1 - a) + cand.box.w * a,
            h: bestTrack.box.h * (1 - a) + cand.box.h * a,
          };
          bestTrack.score = cand.score;
          bestTrack.rawLabel = cand.rawLabel;
          bestTrack.hits = Math.min(20, bestTrack.hits + 1);
          bestTrack.lastSeenMs = nowMs;
        } else {
          this.tracks.push({
            id: this.nextTrackId++,
            category: cand.category,
            rawLabel: cand.rawLabel,
            score: cand.score,
            box: cand.box,
            hits: cand.rawLabel === 'held-object' ? 2 : 1,
            lastSeenMs: nowMs,
          });
        }
      }

      this.tracks = this.tracks.filter((tr) => nowMs - tr.lastSeenMs < 600);
    }

    const confirmed = detectEntities
      ? this.tracks.filter((tr) => tr.hits >= 2)
      : [];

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

    const totalHumans = Math.max(humanIdx, faceLandmarks || poseLandmarks ? 1 : 0);

    return {
      faceLandmarks,
      faceMatrix,
      blendshapes,
      tongueChromaScore,
      handsLandmarks,
      handedness,
      poseLandmarks,
      entities,
      counts: {
        humans: totalHumans,
        objects: objectIdx,
        animals: animalIdx,
      },
    };
  }

  public dispose(): void {
    this.faceLandmarker?.close();
    this.handLandmarker?.close();
    this.poseLandmarker?.close();
    this.objectDetector?.close();
    this.faceLandmarker = null;
    this.handLandmarker = null;
    this.poseLandmarker = null;
    this.objectDetector = null;
    this.ready = false;
  }
}

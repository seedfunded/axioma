import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  ObjectDetector,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import type { DetectedSceneObject, ObjectPatternKind, Vec3 } from '../types';

export interface VisionFrameResult {
  faceLandmarks?: Vec3[];
  faceMatrix?: Float32Array | number[];
  handsLandmarks: Vec3[][];
  handedness: string[];
  poseLandmarks?: Vec3[];
  objects: DetectedSceneObject[];
}

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const OBJECT_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

const PLANAR_TECH_LABELS = new Set([
  'cell phone',
  'laptop',
  'book',
  'tv',
  'keyboard',
  'remote',
  'microwave',
  'refrigerator',
  'suitcase',
]);

const ORGANIC_CURVED_LABELS = new Set([
  'cup',
  'bottle',
  'wine glass',
  'bowl',
  'vase',
  'potted plant',
  'apple',
  'orange',
  'banana',
  'cake',
  'donut',
]);

const CIRCULAR_LABELS = new Set([
  'clock',
  'sports ball',
  'frisbee',
  'umbrella',
  'bicycle',
]);

const STRUCTURAL_LABELS = new Set([
  'chair',
  'couch',
  'bed',
  'dining table',
  'bench',
  'toilet',
]);

function pickPatternForLabel(label: string): ObjectPatternKind {
  const l = label.toLowerCase();
  if (PLANAR_TECH_LABELS.has(l)) return 'golden-grid';
  if (ORGANIC_CURVED_LABELS.has(l)) return 'phyllotaxis';
  if (CIRCULAR_LABELS.has(l)) return 'vesica';
  if (STRUCTURAL_LABELS.has(l)) return 'honeycomb';
  return 'platonic';
}

function smoothLandmarks(prev: Vec3[] | undefined, next: Vec3[], alpha = 0.55): Vec3[] {
  if (!prev || prev.length !== next.length) return next;
  return next.map((p, i) => ({
    x: prev[i].x * (1 - alpha) + p.x * alpha,
    y: prev[i].y * (1 - alpha) + p.y * alpha,
    z: prev[i].z * (1 - alpha) + p.z * alpha,
  }));
}

export class VisionTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private poseLandmarker: PoseLandmarker | null = null;
  private objectDetector: ObjectDetector | null = null;

  private lastVideoTime = -1;
  private lastObjectDetectMs = 0;
  private ready = false;

  private prevFace: Vec3[] | undefined;
  private prevPose: Vec3[] | undefined;
  private prevHands: Vec3[][] = [];
  private smoothedObjects: DetectedSceneObject[] = [];

  public async init(onProgress?: (msg: string) => void): Promise<void> {
    if (this.ready) return;

    onProgress?.('Loading WebAssembly vision runtime…');
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

    onProgress?.('Calibrating facial geometry (478 landmarks)…');
    this.faceLandmarker = await this.createFaceLandmarker(vision, 'GPU').catch(
      () => this.createFaceLandmarker(vision, 'CPU')
    );

    onProgress?.('Calibrating hand kinematics (21 joints × 2)…');
    this.handLandmarker = await this.createHandLandmarker(vision, 'GPU').catch(
      () => this.createHandLandmarker(vision, 'CPU')
    );

    onProgress?.('Calibrating upper-body & arm vectors…');
    this.poseLandmarker = await this.createPoseLandmarker(vision, 'GPU').catch(
      () => this.createPoseLandmarker(vision, 'CPU')
    );

    onProgress?.('Calibrating scene object geometry detector…');
    this.objectDetector = await this.createObjectDetector(vision, 'GPU').catch(
      () => this.createObjectDetector(vision, 'CPU')
    );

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
      outputFaceBlendshapes: false,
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
    delegate: 'GPU' | 'CPU'
  ): Promise<ObjectDetector> {
    return ObjectDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: OBJECT_MODEL_URL, delegate },
      runningMode: 'VIDEO',
      maxResults: 6,
      scoreThreshold: 0.36,
    });
  }

  public detect(
    video: HTMLVideoElement,
    nowMs: number,
    mirror: boolean,
    detectObjects: boolean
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
    const poseLandmarks = rawPose ? smoothLandmarks(this.prevPose, rawPose, 0.52) : undefined;
    this.prevPose = poseLandmarks;

    // Run object detector at ~7.5 Hz when Geometry tab is active so FPS stays locked at 30-60
    if (detectObjects && this.objectDetector && nowMs - this.lastObjectDetectMs > 130) {
      this.lastObjectDetectMs = nowMs;
      const objRes = this.objectDetector.detectForVideo(video, nowMs);
      const vw = video.videoWidth;
      const vh = video.videoHeight;

      const fresh: DetectedSceneObject[] = [];
      let idx = 0;
      for (const det of objRes.detections ?? []) {
        const cat = det.categories?.[0];
        const bbox = det.boundingBox;
        if (!cat || !bbox) continue;
        const label = cat.categoryName.toLowerCase();
        // Exclude 'person' — the user gets dedicated face/pose/hand geometry
        if (label === 'person') continue;

        const normW = bbox.width / vw;
        const normH = bbox.height / vh;
        const normX = mirror
          ? 1 - (bbox.originX + bbox.width) / vw
          : bbox.originX / vw;
        const normY = bbox.originY / vh;

        fresh.push({
          id: `${label}-${idx++}`,
          label: cat.categoryName,
          score: cat.score,
          box: {
            x: Math.max(0, Math.min(1, normX)),
            y: Math.max(0, Math.min(1, normY)),
            w: Math.max(0.02, Math.min(1, normW)),
            h: Math.max(0.02, Math.min(1, normH)),
          },
          pattern: pickPatternForLabel(label),
        });
      }

      // Smooth box positions against previous frame by matching label
      this.smoothedObjects = fresh.map((obj) => {
        const prev = this.smoothedObjects.find((p) => p.label === obj.label);
        if (!prev) return obj;
        const a = 0.42;
        return {
          ...obj,
          box: {
            x: prev.box.x * (1 - a) + obj.box.x * a,
            y: prev.box.y * (1 - a) + obj.box.y * a,
            w: prev.box.w * (1 - a) + obj.box.w * a,
            h: prev.box.h * (1 - a) + obj.box.h * a,
          },
        };
      });
    }

    return {
      faceLandmarks,
      faceMatrix,
      handsLandmarks,
      handedness,
      poseLandmarks,
      objects: detectObjects ? this.smoothedObjects : [],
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

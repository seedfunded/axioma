import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import type { DetectedEntity, EntityCounts, Vec3 } from '../types';
import { BodyMaskEngine } from './bodyMaskEngine';
import { EntityRecognitionEngine } from './entityEngine';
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
  bodyMask: HTMLCanvasElement | null;
}

export type PerformanceTier = 'high' | 'balanced' | 'lite';

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

function smoothLandmarks(prev: Vec3[] | undefined, next: Vec3[], alpha = 0.58): Vec3[] {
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
  private readonly entityEngine = new EntityRecognitionEngine();
  private readonly bodyMaskEngine = new BodyMaskEngine();
  private readonly oralSampler = new SalientHeldObjectDetector();

  private lastVideoTime = -1;
  private lastMonotonicTs = 0;
  private frameCounter = 0;
  private ready = false;
  private usingCpuFallback = false;

  // Offscreen downscaler for >1080p (e.g. 4K) webcams so MediaPipe WASM never chokes
  private readonly inferenceCanvas: HTMLCanvasElement;
  private readonly inferenceCtx: CanvasRenderingContext2D | null;

  private prevFace: Vec3[] | undefined;
  private prevPose: Vec3[] | undefined;
  private prevHands: Vec3[][] = [];

  constructor() {
    this.inferenceCanvas = document.createElement('canvas');
    this.inferenceCtx = this.inferenceCanvas.getContext('2d', { willReadFrequently: false });
  }

  public get isCpuFallback(): boolean {
    return this.usingCpuFallback;
  }

  public async init(onProgress?: (msg: string) => void): Promise<void> {
    if (this.ready) return;

    onProgress?.('Loading WebAssembly vision runtime…');
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

    onProgress?.('Calibrating facial geometry & oral/tongue analyzer…');
    this.faceLandmarker = await this.createFaceLandmarker(vision, 'GPU').catch(() => {
      this.usingCpuFallback = true;
      return this.createFaceLandmarker(vision, 'CPU');
    });

    onProgress?.('Calibrating hand kinematics (21 joints × 2)…');
    this.handLandmarker = await this.createHandLandmarker(vision, 'GPU').catch(() => {
      this.usingCpuFallback = true;
      return this.createHandLandmarker(vision, 'CPU');
    });

    onProgress?.('Calibrating upper-body & arm geometry…');
    this.poseLandmarker = await this.createPoseLandmarker(vision, 'GPU')
      .catch(() => {
        this.usingCpuFallback = true;
        return this.createPoseLandmarker(vision, 'CPU');
      })
      .catch(() => null);

    onProgress?.('Calibrating pixel-accurate body silhouette mask…');
    await this.bodyMaskEngine.init(vision);

    onProgress?.('Calibrating dedicated neural entity census engine…');
    await this.entityEngine.init(vision);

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
      minHandDetectionConfidence: 0.3,
      minHandPresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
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

  /**
   * Produces a strictly monotonically increasing integer timestamp for MediaPipe
   * VIDEO mode so tab switches, sleep/wake, or sub-millisecond jitter never throw
   * a WASM packet timestamp mismatch.
   */
  private nextMonotonicTimestamp(nowMs: number): number {
    const floored = Math.floor(nowMs);
    const ts = floored > this.lastMonotonicTs ? floored : this.lastMonotonicTs + 1;
    this.lastMonotonicTs = ts;
    return ts;
  }

  /**
   * For high-res cameras (>1280px wide, e.g. 1080p/4K USB webcams), downscales
   * the inference input to a crisp 960px-wide canvas while the visible stage still
   * renders the full native camera resolution. Prevents GPU upload bottlenecks on
   * 4K cameras and boosts FPS across all hardware tiers.
   */
  private getInferenceSource(
    video: HTMLVideoElement,
    tier: PerformanceTier
  ): HTMLVideoElement | HTMLCanvasElement {
    const maxW = tier === 'lite' ? 640 : 960;
    if (video.videoWidth <= maxW || !this.inferenceCtx) {
      return video;
    }
    const scale = maxW / video.videoWidth;
    const tw = Math.round(video.videoWidth * scale);
    const th = Math.max(1, Math.round(video.videoHeight * scale));
    if (this.inferenceCanvas.width !== tw || this.inferenceCanvas.height !== th) {
      this.inferenceCanvas.width = tw;
      this.inferenceCanvas.height = th;
    }
    this.inferenceCtx.drawImage(video, 0, 0, tw, th);
    return this.inferenceCanvas;
  }

  public detect(
    video: HTMLVideoElement,
    nowMs: number,
    mirror: boolean,
    detectEntities: boolean,
    computeBodyMask: boolean,
    highFreqHandOnly = false,
    tier: PerformanceTier = 'high'
  ): VisionFrameResult | null {
    if (!this.ready || !this.faceLandmarker || !this.handLandmarker) return null;
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return null;
    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;
    this.frameCounter++;

    const ts = this.nextMonotonicTimestamp(nowMs);
    const source = this.getInferenceSource(video, tier);

    const mapPoint = (p: Vec3): Vec3 => ({
      x: mirror ? 1 - p.x : p.x,
      y: p.y,
      z: p.z,
    });

    // Adaptive cadence for secondary models so Face + Hand always stay responsive
    const poseStride = tier === 'high' ? 1 : tier === 'balanced' ? 2 : 3;
    const entityIntervalMs = tier === 'high' ? 120 : tier === 'balanced' ? 240 : 480;
    const maskIntervalMs = tier === 'high' ? 42 : tier === 'balanced' ? 85 : 165;

    let handRes = null;
    try {
      handRes = this.handLandmarker.detectForVideo(source, ts);
    } catch {
      handRes = null;
    }

    let faceRes = null;
    if (!highFreqHandOnly) {
      try {
        faceRes = this.faceLandmarker.detectForVideo(source, ts);
      } catch {
        faceRes = null;
      }
    }

    let poseRes = null;
    const runPoseThisFrame =
      !highFreqHandOnly && !!this.poseLandmarker && this.frameCounter % poseStride === 0;
    if (runPoseThisFrame) {
      try {
        poseRes = this.poseLandmarker!.detectForVideo(source, ts);
      } catch {
        poseRes = null;
      }
    }

    const rawFace = faceRes?.faceLandmarks?.[0]?.map(mapPoint);
    const faceLandmarks = rawFace ? smoothLandmarks(this.prevFace, rawFace, 0.62) : undefined;
    this.prevFace = faceLandmarks;

    const faceMatrix = faceRes?.facialTransformationMatrixes?.[0]?.data;

    const blendshapes: Record<string, number> = {};
    const cats = faceRes?.faceBlendshapes?.[0]?.categories ?? [];
    for (const c of cats) {
      blendshapes[c.categoryName] = c.score;
    }

    let tongueChromaScore = 0;
    if (!highFreqHandOnly && faceLandmarks && faceLandmarks.length > 400) {
      const jawOpen = blendshapes['jawOpen'] ?? 0;
      if (jawOpen > 0.22) {
        tongueChromaScore = this.oralSampler.measureTonguePresence(
          video,
          mirror,
          faceLandmarks[13],
          faceLandmarks[14],
          faceLandmarks[78],
          faceLandmarks[308]
        );
      }
    }

    const rawHands = (handRes?.landmarks ?? []).map((hand) => hand.map(mapPoint));
    const handsLandmarks = highFreqHandOnly
      ? rawHands
      : rawHands.map((h, i) => smoothLandmarks(this.prevHands[i], h, 0.68));
    this.prevHands = handsLandmarks;

    const handedness = (handRes?.handednesses ?? []).map((h) => {
      const name = h[0]?.categoryName ?? 'Hand';
      if (!mirror) return name;
      return name === 'Left' ? 'Right' : name === 'Right' ? 'Left' : name;
    });

    let poseLandmarks: Vec3[] | undefined = this.prevPose;
    if (runPoseThisFrame) {
      const rawPose = poseRes?.landmarks?.[0]?.map(mapPoint);
      poseLandmarks = rawPose ? smoothLandmarks(this.prevPose, rawPose, 0.56) : undefined;
      this.prevPose = poseLandmarks;
    }

    const hasPrimaryHuman = !!(faceLandmarks || poseLandmarks);
    const census = detectEntities
      ? this.entityEngine.analyze(source, ts, mirror, hasPrimaryHuman, handsLandmarks, entityIntervalMs)
      : {
          entities: [],
          counts: { humans: hasPrimaryHuman ? 1 : 0, objects: 0, animals: 0 },
        };

    const bodyMask = computeBodyMask
      ? this.bodyMaskEngine.update(source, ts, mirror, maskIntervalMs)
      : null;

    return {
      faceLandmarks,
      faceMatrix,
      blendshapes,
      tongueChromaScore,
      handsLandmarks,
      handedness,
      poseLandmarks,
      entities: census.entities,
      counts: census.counts,
      bodyMask,
    };
  }

  public dispose(): void {
    try {
      this.faceLandmarker?.close();
      this.handLandmarker?.close();
      this.poseLandmarker?.close();
      this.entityEngine.dispose();
      this.bodyMaskEngine.dispose();
    } catch {
      // Ignore teardown errors on already-closed WASM instances
    }
    this.faceLandmarker = null;
    this.handLandmarker = null;
    this.poseLandmarker = null;
    this.ready = false;
  }
}

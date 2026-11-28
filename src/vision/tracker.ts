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

type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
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
  private visionPromise: Promise<VisionFileset> | null = null;
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private poseLandmarker: PoseLandmarker | null = null;
  private readonly entityEngine = new EntityRecognitionEngine();
  private readonly bodyMaskEngine = new BodyMaskEngine();
  private readonly oralSampler = new SalientHeldObjectDetector();

  private lastVideoTime = -1;
  private lastMonotonicTs = 0;
  private ready = false;
  private secondaryStarted = false;
  private disposed = false;
  private usingCpuFallback = false;

  // Offscreen downscaler ONLY for >1280px (e.g. 1080p/4K USB) cameras so MediaPipe stays fast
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

  /**
   * Silently preloads the MediaPipe WASM runtime on page load (before the user
   * clicks Initialize) so startup feels near-instant on both Safari and Chrome.
   */
  public prewarm(): void {
    if (!this.visionPromise) {
      this.visionPromise = FilesetResolver.forVisionTasks(WASM_CDN).catch((err) => {
        this.visionPromise = null;
        throw err;
      });
    }
  }

  private getVision(): Promise<VisionFileset> {
    if (!this.visionPromise) {
      this.prewarm();
    }
    return this.visionPromise!;
  }

  /**
   * Fast parallel initialization: loads Face + Hand landmarkers concurrently so the
   * live optical stage opens immediately, then warms up Pose, Body Mask, and Entity
   * Census in the background without blocking the user.
   */
  public async init(onProgress?: (msg: string) => void): Promise<void> {
    if (this.ready) return;
    this.disposed = false;

    onProgress?.('Calibrating optical runtime & core sensors…');
    const vision = await this.getVision();

    const [face, hand] = await Promise.all([
      this.createFaceLandmarker(vision, 'GPU').catch(() => {
        this.usingCpuFallback = true;
        return this.createFaceLandmarker(vision, 'CPU');
      }),
      this.createHandLandmarker(vision, 'GPU').catch(() => {
        this.usingCpuFallback = true;
        return this.createHandLandmarker(vision, 'CPU');
      }),
    ]);

    if (this.disposed) {
      face.close();
      hand.close();
      return;
    }

    this.faceLandmarker = face;
    this.handLandmarker = hand;
    this.ready = true;
    onProgress?.('Core optical sensors ready.');

    // Warm up secondary engines in parallel in the background so startup never stalls
    this.initSecondaryEngines(vision);
  }

  private initSecondaryEngines(vision: VisionFileset): void {
    if (this.secondaryStarted) return;
    this.secondaryStarted = true;

    void Promise.allSettled([
      this.createPoseLandmarker(vision, 'GPU')
        .catch(() => this.createPoseLandmarker(vision, 'CPU'))
        .then((pose) => {
          if (this.disposed) {
            pose.close();
            return;
          }
          this.poseLandmarker = pose;
        }),
      this.bodyMaskEngine.init(vision),
      this.entityEngine.init(vision),
    ]);
  }

  private async createFaceLandmarker(
    vision: VisionFileset,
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
    vision: VisionFileset,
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
    vision: VisionFileset,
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
   * Passes 720p webcams directly to MediaPipe with ZERO extra canvas copy overhead.
   * Only downscales >1280px (e.g., 1080p/4K USB) webcams to 960px for WASM inference
   * while the visible stage renders the full native camera resolution.
   */
  private getInferenceSource(video: HTMLVideoElement): HTMLVideoElement | HTMLCanvasElement {
    if (video.videoWidth <= 1280 || !this.inferenceCtx) {
      return video;
    }
    const maxW = 960;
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
    runPose = true
  ): VisionFrameResult | null {
    if (!this.ready || !this.faceLandmarker || !this.handLandmarker) return null;
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return null;
    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;

    const ts = this.nextMonotonicTimestamp(nowMs);
    const source = this.getInferenceSource(video);

    const mapPoint = (p: Vec3): Vec3 => ({
      x: mirror ? 1 - p.x : p.x,
      y: p.y,
      z: p.z,
    });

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
    const shouldRunPose = !highFreqHandOnly && runPose && !!this.poseLandmarker;
    if (shouldRunPose) {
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

    const rawPose = shouldRunPose ? poseRes?.landmarks?.[0]?.map(mapPoint) : undefined;
    const poseLandmarks = rawPose ? smoothLandmarks(this.prevPose, rawPose, 0.56) : undefined;
    this.prevPose = poseLandmarks;

    const hasPrimaryHuman = !!(faceLandmarks || poseLandmarks);
    const census = detectEntities
      ? this.entityEngine.analyze(source, ts, mirror, hasPrimaryHuman, handsLandmarks, 120)
      : {
          entities: [],
          counts: { humans: hasPrimaryHuman ? 1 : 0, objects: 0, animals: 0 },
        };

    const bodyMask = computeBodyMask
      ? this.bodyMaskEngine.update(source, ts, mirror, 42)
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
    this.disposed = true;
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
    this.secondaryStarted = false;
  }
}

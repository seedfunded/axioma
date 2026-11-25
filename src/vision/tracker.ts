import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
} from '@mediapipe/tasks-vision';
import type { Vec3 } from '../types';

export interface VisionFrameResult {
  faceLandmarks?: Vec3[];
  faceMatrix?: Float32Array | number[];
  handsLandmarks: Vec3[][];
  handedness: string[];
}

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class VisionTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private lastVideoTime = -1;
  private ready = false;

  public async init(onProgress?: (msg: string) => void): Promise<void> {
    if (this.ready) return;

    onProgress?.('Loading WebAssembly vision runtime…');
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

    onProgress?.('Initializing 478-point facial geometry model…');
    this.faceLandmarker = await this.createFaceLandmarker(vision, 'GPU').catch(
      () => this.createFaceLandmarker(vision, 'CPU')
    );

    onProgress?.('Initializing 21-point hand kinematics model…');
    this.handLandmarker = await this.createHandLandmarker(vision, 'GPU').catch(
      () => this.createHandLandmarker(vision, 'CPU')
    );

    this.ready = true;
    onProgress?.('Optical instrument calibrated.');
  }

  private async createFaceLandmarker(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    delegate: 'GPU' | 'CPU'
  ): Promise<FaceLandmarker> {
    return FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_MODEL_URL,
        delegate,
      },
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
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  }

  public detect(video: HTMLVideoElement, nowMs: number, mirror: boolean): VisionFrameResult | null {
    if (!this.ready || !this.faceLandmarker || !this.handLandmarker) return null;
    if (video.readyState < 2 || video.videoWidth === 0) return null;
    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;

    const faceRes = this.faceLandmarker.detectForVideo(video, nowMs);
    const handRes = this.handLandmarker.detectForVideo(video, nowMs);

    const mapPoint = (p: Vec3): Vec3 => ({
      x: mirror ? 1 - p.x : p.x,
      y: p.y,
      z: p.z,
    });

    const faceLandmarks = faceRes.faceLandmarks?.[0]?.map(mapPoint);
    const faceMatrix = faceRes.facialTransformationMatrixes?.[0]?.data;

    const handsLandmarks = (handRes.landmarks ?? []).map((hand) =>
      hand.map(mapPoint)
    );
    const handedness = (handRes.handednesses ?? []).map((h) => {
      const name = h[0]?.categoryName ?? 'Hand';
      if (!mirror) return name;
      return name === 'Left' ? 'Right' : name === 'Right' ? 'Left' : name;
    });

    return {
      faceLandmarks,
      faceMatrix,
      handsLandmarks,
      handedness,
    };
  }

  public dispose(): void {
    this.faceLandmarker?.close();
    this.handLandmarker?.close();
    this.faceLandmarker = null;
    this.handLandmarker = null;
    this.ready = false;
  }
}

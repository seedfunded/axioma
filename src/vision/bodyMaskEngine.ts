import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

const SELFIE_SEGMENTER_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';

/**
 * Real-time on-device human silhouette segmentation engine powered by MediaPipe
 * ImageSegmenter (Selfie Segmenter). Produces a crisp, mirrored offscreen alpha
 * mask canvas so body & neck geometry clips pixel-accurately to the user's real
 * posture and silhouette in any angle or movement.
 */
export class BodyMaskEngine {
  private segmenter: ImageSegmenter | null = null;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private lastSegmentMs = 0;
  private hasMask = false;

  constructor() {
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = 256;
    this.maskCanvas.height = 144;
    const ctx = this.maskCanvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create offscreen canvas for body mask');
    this.maskCtx = ctx;
  }

  public async init(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
  ): Promise<void> {
    this.segmenter = await this.createSegmenter(vision, 'GPU')
      .catch(() => this.createSegmenter(vision, 'CPU'))
      .catch(() => null);
  }

  private async createSegmenter(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    delegate: 'GPU' | 'CPU'
  ): Promise<ImageSegmenter> {
    return ImageSegmenter.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: SELFIE_SEGMENTER_URL,
        delegate,
      },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
  }

  public update(
    source: HTMLVideoElement | HTMLCanvasElement,
    nowMs: number,
    mirror: boolean,
    minIntervalMs = 42
  ): HTMLCanvasElement | null {
    const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    if (
      !this.segmenter ||
      sw === 0 ||
      (source instanceof HTMLVideoElement && source.readyState < 2)
    ) {
      return this.hasMask ? this.maskCanvas : null;
    }

    if (nowMs - this.lastSegmentMs < minIntervalMs && this.hasMask) {
      return this.maskCanvas;
    }
    this.lastSegmentMs = nowMs;

    try {
      const result = this.segmenter.segmentForVideo(source, nowMs);
      const masks = result.confidenceMasks;
      // Selfie Segmenter outputs either [person] (len 1) or [background, person] (len 2)
      const confMask = masks && masks.length > 1 ? masks[1] : masks?.[0];
      if (!confMask) {
        masks?.forEach((m) => m.close());
        result.close();
        return this.hasMask ? this.maskCanvas : null;
      }

      const mw = confMask.width;
      const mh = confMask.height;
      const floats = confMask.getAsFloat32Array();

      if (this.maskCanvas.width !== mw || this.maskCanvas.height !== mh) {
        this.maskCanvas.width = mw;
        this.maskCanvas.height = mh;
      }

      const img = this.maskCtx.createImageData(mw, mh);
      const data = img.data;

      for (let y = 0; y < mh; y++) {
        const rowOff = y * mw;
        for (let x = 0; x < mw; x++) {
          const srcX = mirror ? mw - 1 - x : x;
          const conf = floats[rowOff + srcX];
          const alpha =
            conf <= 0.35
              ? 0
              : conf >= 0.65
                ? 255
                : Math.round(((conf - 0.35) / 0.3) * 255);
          const idx = (rowOff + x) * 4;
          data[idx] = 255;
          data[idx + 1] = 255;
          data[idx + 2] = 255;
          data[idx + 3] = alpha;
        }
      }

      this.maskCtx.putImageData(img, 0, 0);
      this.hasMask = true;
      masks?.forEach((m) => m.close());
      result.close();
    } catch {
      // Gracefully retain previous mask if a single video frame drops
    }

    return this.hasMask ? this.maskCanvas : null;
  }

  public dispose(): void {
    this.segmenter?.close();
    this.segmenter = null;
    this.hasMask = false;
  }
}

import type { FlowVector, MotionMetrics } from '../types';

/**
 * Lightweight Horn-Schunck / gradient optical flow on a downscaled luminance grid.
 * Runs in <0.4ms per frame so 60 FPS rendering is never impacted.
 */
export class OpticalFlowEstimator {
  private readonly cols = 20;
  private readonly rows = 12;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private prevLuma: Float32Array | null = null;
  private smoothVx: Float32Array;
  private smoothVy: Float32Array;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.cols;
    this.canvas.height = this.rows;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to create offscreen 2D context for optical flow');
    this.ctx = ctx;
    this.smoothVx = new Float32Array(this.cols * this.rows);
    this.smoothVy = new Float32Array(this.cols * this.rows);
  }

  public compute(video: HTMLVideoElement, mirror: boolean): MotionMetrics {
    if (video.readyState < 2 || video.videoWidth === 0) {
      return { kineticEnergy: 0, dominantAngleDeg: 0, activeCells: 0, vectors: [] };
    }

    this.ctx.save();
    if (mirror) {
      this.ctx.translate(this.cols, 0);
      this.ctx.scale(-1, 1);
    }
    this.ctx.drawImage(video, 0, 0, this.cols, this.rows);
    this.ctx.restore();

    const { data } = this.ctx.getImageData(0, 0, this.cols, this.rows);
    const luma = new Float32Array(this.cols * this.rows);
    for (let i = 0; i < luma.length; i++) {
      const o = i * 4;
      luma[i] = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) / 255;
    }

    if (!this.prevLuma) {
      this.prevLuma = luma;
      return { kineticEnergy: 0, dominantAngleDeg: 0, activeCells: 0, vectors: [] };
    }

    const vectors: FlowVector[] = [];
    let energySum = 0;
    let sumVx = 0;
    let sumVy = 0;
    let activeCells = 0;

    for (let y = 1; y < this.rows - 1; y++) {
      for (let x = 1; x < this.cols - 1; x++) {
        const idx = y * this.cols + x;
        const ix = (luma[idx + 1] - luma[idx - 1]) * 0.5;
        const iy = (luma[idx + this.cols] - luma[idx - this.cols]) * 0.5;
        const it = luma[idx] - this.prevLuma[idx];

        const denom = ix * ix + iy * iy + 0.015;
        const rawVx = (-ix * it) / denom;
        const rawVy = (-iy * it) / denom;

        // Clamp and temporally smooth
        const clampedVx = Math.max(-2.5, Math.min(2.5, rawVx));
        const clampedVy = Math.max(-2.5, Math.min(2.5, rawVy));

        const vx = this.smoothVx[idx] * 0.65 + clampedVx * 0.35;
        const vy = this.smoothVy[idx] * 0.65 + clampedVy * 0.35;
        this.smoothVx[idx] = vx;
        this.smoothVy[idx] = vy;

        const mag = Math.hypot(vx, vy);
        if (mag > 0.06) {
          activeCells++;
          energySum += mag * mag;
          sumVx += vx;
          sumVy += vy;
          vectors.push({
            x: (x + 0.5) / this.cols,
            y: (y + 0.5) / this.rows,
            vx,
            vy,
            mag,
          });
        }
      }
    }

    this.prevLuma = luma;

    const kineticEnergy = Math.min(100, energySum * 14);
    const dominantAngleDeg =
      activeCells > 0 ? (Math.atan2(sumVy, sumVx) * 180) / Math.PI : 0;

    return {
      kineticEnergy,
      dominantAngleDeg,
      activeCells,
      vectors,
    };
  }
}

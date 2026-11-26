import type { HandMetrics, Vec2, VideoViewport } from '../types';

/**
 * Dedicated 1D One-Euro Adaptive Filter tuned for air-calligraphy.
 * Eliminates micro-jitter at low speeds while preserving near-zero lag during fast sweeps.
 */
class OneEuro1D {
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev = 0;

  constructor(
    private readonly minCutoff: number,
    private readonly beta: number,
    private readonly dCutoff = 1.0
  ) {}

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / Math.max(1e-4, dt));
  }

  public filter(x: number, nowSec: number): number {
    if (this.xPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = nowSec;
      return x;
    }

    const dt = Math.max(1 / 240, Math.min(0.12, nowSec - this.tPrev));
    this.tPrev = nowSec;

    const dx = (x - this.xPrev) / dt;
    const aD = this.alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    this.dxPrev = dxHat;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const aX = this.alpha(cutoff, dt);
    const xHat = aX * x + (1 - aX) * this.xPrev;
    this.xPrev = xHat;
    return xHat;
  }

  public reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = 0;
  }
}

export interface AirPenFrame {
  /** Whether a hand is currently tracked or inside the brief dropout grace window. */
  hasHand: boolean;
  /** Filtered normalized video-space cursor position (0..1, 0..1). */
  cursor: Vec2 | null;
  /** Scale-invariant pinch ratio = dist(thumbTip, indexTip) / palmScale. Lower = tighter pinch. */
  pinchRatio: number;
  /** Hysteresis-stabilized pen-down state (true while actively drawing). */
  isPinching: boolean;
  /** True on the exact frame a stroke just started. */
  strokeJustStarted: boolean;
  /** True on the exact frame a stroke just finished cleanly. */
  strokeJustEnded: boolean;
}

/**
 * Dedicated High-Precision Air-Sketch Engine:
 * - Scale-invariant palm-normalized pinch detection (works at any distance from camera)
 * - Schmitt-trigger hysteresis + 140ms dropout grace window (zero broken strokes)
 * - Adaptive One-Euro 2D cursor filter (butter-smooth lines, zero lag on fast sweeps)
 * - Chaikin curve smoothing + quadratic Bezier spline renderer
 */
export class AirSketchEngine {
  private readonly filterX = new OneEuro1D(1.85, 0.11, 1.0);
  private readonly filterY = new OneEuro1D(1.85, 0.11, 1.0);
  private readonly pinchRatioFilter = new OneEuro1D(4.5, 0.05, 1.0);

  private isPinching = false;
  private lastHandSeenMs = 0;
  private releaseCandidateStartMs: number | null = null;
  private lastCursor: Vec2 | null = null;

  // Hysteresis thresholds relative to palm size (wrist[0] -> middleMCP[9])
  private readonly enterPinchRatio = 0.45;
  private readonly exitPinchRatio = 0.62;
  private readonly releaseGraceMs = 135; // Prevents 1-4 frame jitter from splitting a stroke
  private readonly handDropoutGraceMs = 150;

  public reset(): void {
    this.filterX.reset();
    this.filterY.reset();
    this.pinchRatioFilter.reset();
    this.isPinching = false;
    this.releaseCandidateStartMs = null;
    this.lastCursor = null;
  }

  public update(
    hand: HandMetrics | undefined,
    nowMs: number,
    aspect: number,
    suppressPinch: boolean
  ): AirPenFrame {
    const nowSec = nowMs * 0.001;
    const prevPinching = this.isPinching;

    if (!hand || !hand.landmarks || hand.landmarks.length < 21) {
      // Hold state briefly during a 1-4 frame MediaPipe hand dropout
      if (this.isPinching && nowMs - this.lastHandSeenMs <= this.handDropoutGraceMs) {
        return {
          hasHand: true,
          cursor: this.lastCursor,
          pinchRatio: 0.35,
          isPinching: true,
          strokeJustStarted: false,
          strokeJustEnded: false,
        };
      }

      const ended = this.isPinching;
      this.isPinching = false;
      this.releaseCandidateStartMs = null;
      if (nowMs - this.lastHandSeenMs > 400) {
        this.filterX.reset();
        this.filterY.reset();
        this.pinchRatioFilter.reset();
        this.lastCursor = null;
      }

      return {
        hasHand: false,
        cursor: null,
        pinchRatio: 1.5,
        isPinching: false,
        strokeJustStarted: false,
        strokeJustEnded: ended,
      };
    }

    this.lastHandSeenMs = nowMs;
    const lm = hand.landmarks;
    const wrist = lm[0];
    const thumbTip = lm[4];
    const indexMCP = lm[5];
    const indexTip = lm[8];
    const middleMCP = lm[9];
    const pinkyMCP = lm[17];

    // Aspect-corrected palm reference scale (invariant to camera distance!)
    const palmHeight = Math.hypot((wrist.x - middleMCP.x) * aspect, wrist.y - middleMCP.y);
    const palmWidth = Math.hypot((indexMCP.x - pinkyMCP.x) * aspect, indexMCP.y - pinkyMCP.y);
    const palmScale = Math.max(0.055, palmHeight * 0.72 + palmWidth * 0.48);

    const pinchDist2D = Math.hypot((thumbTip.x - indexTip.x) * aspect, thumbTip.y - indexTip.y);
    const rawRatio = pinchDist2D / palmScale;
    const pinchRatio = this.pinchRatioFilter.filter(rawRatio, nowSec);

    // Schmitt-trigger hysteresis with release grace window
    if (suppressPinch) {
      this.isPinching = false;
      this.releaseCandidateStartMs = null;
    } else if (!this.isPinching) {
      if (pinchRatio < this.enterPinchRatio) {
        this.isPinching = true;
        this.releaseCandidateStartMs = null;
      }
    } else {
      if (pinchRatio > this.exitPinchRatio) {
        if (this.releaseCandidateStartMs === null) {
          this.releaseCandidateStartMs = nowMs;
        } else if (nowMs - this.releaseCandidateStartMs >= this.releaseGraceMs) {
          this.isPinching = false;
          this.releaseCandidateStartMs = null;
        }
      } else {
        this.releaseCandidateStartMs = null;
      }
    }

    // Stabilized pen point: blend slightly toward thumb tip when pinching to eliminate occlusion wobble
    const rawX = this.isPinching ? indexTip.x * 0.74 + thumbTip.x * 0.26 : indexTip.x;
    const rawY = this.isPinching ? indexTip.y * 0.74 + thumbTip.y * 0.26 : indexTip.y;

    const fx = this.filterX.filter(rawX, nowSec);
    const fy = this.filterY.filter(rawY, nowSec);
    const cursor: Vec2 = { x: fx, y: fy };
    this.lastCursor = cursor;

    return {
      hasHand: true,
      cursor,
      pinchRatio,
      isPinching: this.isPinching,
      strokeJustStarted: !prevPinching && this.isPinching,
      strokeJustEnded: prevPinching && !this.isPinching,
    };
  }

  /**
   * Appends a filtered point to an active stroke with micro-deadzone + online 3-point smoothing.
   */
  public appendStrokePoint(stroke: Vec2[], pt: Vec2): void {
    const n = stroke.length;
    if (n === 0) {
      stroke.push({ x: pt.x, y: pt.y });
      return;
    }
    const last = stroke[n - 1];
    const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
    if (dist < 0.0032) return;

    stroke.push({ x: pt.x, y: pt.y });

    // Light online 3-point Laplacian smoothing on the previous vertex for instant buttery curves
    if (stroke.length >= 3) {
      const a = stroke[stroke.length - 3];
      const b = stroke[stroke.length - 2];
      const c = stroke[stroke.length - 1];
      b.x = b.x * 0.62 + (a.x + c.x) * 0.19;
      b.y = b.y * 0.62 + (a.y + c.y) * 0.19;
    }
  }

  /**
   * Applies Chaikin corner-cutting subdivision so raw strokes become silky smooth
   * before complex DFT epicycle decomposition.
   */
  public smoothStrokeForFourier(raw: Vec2[], iterations = 2): Vec2[] {
    if (raw.length < 4) return raw.slice();
    let pts = raw.slice();
    for (let iter = 0; iter < iterations; iter++) {
      const next: Vec2[] = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        next.push(
          { x: 0.75 * p0.x + 0.25 * p1.x, y: 0.75 * p0.y + 0.25 * p1.y },
          { x: 0.25 * p0.x + 0.75 * p1.x, y: 0.25 * p0.y + 0.75 * p1.y }
        );
      }
      next.push(pts[pts.length - 1]);
      pts = next;
    }
    return pts;
  }

  /**
   * Renders a normalized stroke as a continuous quadratic Bezier midpoint spline
   * (zero polygonal corners — smooth like butter).
   */
  public drawSmoothStroke(
    ctx: CanvasRenderingContext2D,
    stroke: Vec2[],
    vp: VideoViewport,
    color: string,
    lineWidth: number,
    haloColor: string
  ): void {
    if (stroke.length < 2) return;

    const toScreen = (p: Vec2) => ({
      x: vp.dx + p.x * vp.drawW,
      y: vp.dy + p.y * vp.drawH,
    });

    const buildPath = () => {
      ctx.beginPath();
      const p0 = toScreen(stroke[0]);
      ctx.moveTo(p0.x, p0.y);

      if (stroke.length === 2) {
        const p1 = toScreen(stroke[1]);
        ctx.lineTo(p1.x, p1.y);
        return;
      }

      for (let i = 1; i < stroke.length - 1; i++) {
        const curr = toScreen(stroke[i]);
        const next = toScreen(stroke[i + 1]);
        const midX = (curr.x + next.x) * 0.5;
        const midY = (curr.y + next.y) * 0.5;
        ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
      }

      const last = toScreen(stroke[stroke.length - 1]);
      ctx.lineTo(last.x, last.y);
    };

    buildPath();
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = lineWidth + 2.4;
    ctx.stroke();

    buildPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

import type { HandMetrics, Vec2, Vec3, VideoViewport } from '../types';

/**
 * 1D One-Euro Adaptive Filter tuned specifically for 30–60 FPS air-writing.
 * Only steps on fresh camera frames so 30 FPS webcams inside 60 Hz loops
 * never produce velocity sawtooth jitter.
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

    const dt = Math.max(1 / 120, Math.min(0.15, nowSec - this.tPrev));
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

function dist3D(a: Vec3, b: Vec3, aspect: number): number {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  const dz = (a.z - b.z) * aspect * 0.75;
  return Math.hypot(dx, dy, dz);
}

function jointAngleDeg(a: Vec3, b: Vec3, c: Vec3, aspect: number): number {
  const ux = (a.x - b.x) * aspect;
  const uy = a.y - b.y;
  const uz = (a.z - b.z) * aspect * 0.75;
  const vx = (c.x - b.x) * aspect;
  const vy = c.y - b.y;
  const vz = (c.z - b.z) * aspect * 0.75;
  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-6 || magV < 1e-6) return 180;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (magU * magV)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export type PenGestureKind = 'none' | 'hover' | 'point' | 'pinch';

export interface AirPenFrame {
  hasHand: boolean;
  /** Butter-smooth 60 FPS interpolated cursor in normalized video space (0..1, 0..1). */
  cursor: Vec2 | null;
  /** Active gesture mode: 'point' (1 finger up), 'pinch' (thumb+index), or 'hover' (open hand / 2+ fingers). */
  gesture: PenGestureKind;
  /** True when pen is actively drawing ink. */
  isDrawing: boolean;
  /** True on the exact frame a stroke starts. */
  strokeJustStarted: boolean;
  /** True on the exact frame a stroke ends cleanly. */
  strokeJustEnded: boolean;
}

/**
 * Angle-Invariant Air-Writing Engine (v2):
 * 1. Works at ANY laptop webcam tilt/angle/distance using 3D joint angles & index-bone scaling:
 *    - Point 1 finger (index extended, middle & ring curled) => DRAW immediately!
 *    - Raise 2+ fingers / open palm => HOVER (pen up, move freely or touch buttons).
 *    - Thumb + Index pinch (normalized by index bone length) => ALSO DRAWS!
 * 2. Fresh-frame One-Euro deduplication + 60 FPS visual easing eliminates 30fps-in-60Hz stutter.
 * 3. Hysteresis + 160ms dropout grace window prevents broken strokes during fast hand sweeps.
 * 4. Quadratic Bezier midpoint splines + 2-pass Chaikin smoothing for silky ink & Fourier curves.
 */
export class AirSketchEngine {
  private readonly filterX = new OneEuro1D(2.1, 0.14, 1.0);
  private readonly filterY = new OneEuro1D(2.1, 0.14, 1.0);

  private isDrawing = false;
  private activeGesture: PenGestureKind = 'none';
  private lastHandSeenMs = 0;
  private releaseCandidateStartMs: number | null = null;

  // Fresh-frame tracking to avoid feeding duplicate 30fps frames into the 60fps One-Euro filter
  private lastRawX = -1;
  private lastRawY = -1;
  private filteredTarget: Vec2 | null = null;
  private visualCursor: Vec2 | null = null;

  private readonly releaseGraceMs = 150;
  private readonly handDropoutGraceMs = 170;

  public reset(): void {
    this.filterX.reset();
    this.filterY.reset();
    this.isDrawing = false;
    this.activeGesture = 'none';
    this.releaseCandidateStartMs = null;
    this.lastRawX = -1;
    this.lastRawY = -1;
    this.filteredTarget = null;
    this.visualCursor = null;
  }

  public update(
    hand: HandMetrics | undefined,
    nowMs: number,
    aspect: number,
    suppressDraw: boolean
  ): AirPenFrame {
    const nowSec = nowMs * 0.001;
    const prevDrawing = this.isDrawing;

    if (!hand || !hand.landmarks || hand.landmarks.length < 21) {
      if (this.isDrawing && nowMs - this.lastHandSeenMs <= this.handDropoutGraceMs) {
        return {
          hasHand: true,
          cursor: this.visualCursor,
          gesture: this.activeGesture,
          isDrawing: true,
          strokeJustStarted: false,
          strokeJustEnded: false,
        };
      }

      const ended = this.isDrawing;
      this.isDrawing = false;
      this.activeGesture = 'none';
      this.releaseCandidateStartMs = null;
      if (nowMs - this.lastHandSeenMs > 450) {
        this.reset();
      }

      return {
        hasHand: false,
        cursor: null,
        gesture: 'none',
        isDrawing: false,
        strokeJustStarted: false,
        strokeJustEnded: ended,
      };
    }

    this.lastHandSeenMs = nowMs;
    const lm = hand.landmarks;
    const wrist = lm[0];
    const thumbTip = lm[4];
    const indexMCP = lm[5];
    const indexPIP = lm[6];
    const indexDIP = lm[7];
    const indexTip = lm[8];

    // 1. Angle-invariant finger extension analysis (works regardless of laptop camera tilt!)
    const indexAngle = jointAngleDeg(indexMCP, indexPIP, indexTip, aspect);
    const indexReach =
      dist3D(wrist, indexTip, aspect) / Math.max(1e-4, dist3D(wrist, indexPIP, aspect));
    const indexUp = indexAngle > 130 && indexReach > 1.06;

    const middleAngle = jointAngleDeg(lm[9], lm[10], lm[12], aspect);
    const middleReach =
      dist3D(wrist, lm[12], aspect) / Math.max(1e-4, dist3D(wrist, lm[10], aspect));
    const middleUp = middleAngle > 142 && middleReach > 1.15;

    const ringAngle = jointAngleDeg(lm[13], lm[14], lm[16], aspect);
    const ringReach =
      dist3D(wrist, lm[16], aspect) / Math.max(1e-4, dist3D(wrist, lm[14], aspect));
    const ringUp = ringAngle > 142 && ringReach > 1.15;

    // 2. Bone-length-normalized 3D pinch (never collapses when palm is foreshortened)
    const indexBoneLen = Math.max(
      0.04,
      dist3D(indexMCP, indexPIP, aspect) +
        dist3D(indexPIP, indexDIP, aspect) +
        dist3D(indexDIP, indexTip, aspect)
    );
    const pinchRatio = dist3D(thumbTip, indexTip, aspect) / indexBoneLen;

    // Hysteresis thresholds for pinch
    const isPinchNow = this.isDrawing ? pinchRatio < 0.58 : pinchRatio < 0.42;
    // Natural 1-finger air-writing: index extended, middle & ring curled
    const isPointWriteNow = indexUp && !middleUp && !ringUp;

    const rawWantsDraw = !suppressDraw && (isPointWriteNow || isPinchNow);
    const detectedGesture: PenGestureKind = isPointWriteNow
      ? 'point'
      : isPinchNow
        ? 'pinch'
        : 'hover';

    // 3. Stabilized pen-down state machine with release grace window
    if (suppressDraw) {
      this.isDrawing = false;
      this.releaseCandidateStartMs = null;
      this.activeGesture = 'hover';
    } else if (!this.isDrawing) {
      if (rawWantsDraw) {
        this.isDrawing = true;
        this.activeGesture = detectedGesture;
        this.releaseCandidateStartMs = null;
      } else {
        this.activeGesture = 'hover';
      }
    } else {
      if (rawWantsDraw) {
        this.activeGesture = detectedGesture;
        this.releaseCandidateStartMs = null;
      } else {
        if (this.releaseCandidateStartMs === null) {
          this.releaseCandidateStartMs = nowMs;
        } else if (nowMs - this.releaseCandidateStartMs >= this.releaseGraceMs) {
          this.isDrawing = false;
          this.activeGesture = 'hover';
          this.releaseCandidateStartMs = null;
        }
      }
    }

    // 4. Pen position: always track pure index fingertip for 1-finger pointing & hovering;
    // blend slightly toward thumb only when pinching
    const usePinchBlend = this.isDrawing && this.activeGesture === 'pinch';
    const rawX = usePinchBlend ? indexTip.x * 0.78 + thumbTip.x * 0.22 : indexTip.x;
    const rawY = usePinchBlend ? indexTip.y * 0.78 + thumbTip.y * 0.22 : indexTip.y;

    const isFreshCameraFrame =
      Math.abs(rawX - this.lastRawX) > 1e-6 || Math.abs(rawY - this.lastRawY) > 1e-6;

    if (isFreshCameraFrame || !this.filteredTarget) {
      this.lastRawX = rawX;
      this.lastRawY = rawY;
      this.filteredTarget = {
        x: this.filterX.filter(rawX, nowSec),
        y: this.filterY.filter(rawY, nowSec),
      };
    }

    // 60 FPS butter-smooth visual interpolation toward the One-Euro target
    if (!this.visualCursor) {
      this.visualCursor = { ...this.filteredTarget };
    } else {
      const ease = 0.62;
      this.visualCursor = {
        x: this.visualCursor.x + (this.filteredTarget.x - this.visualCursor.x) * ease,
        y: this.visualCursor.y + (this.filteredTarget.y - this.visualCursor.y) * ease,
      };
    }

    return {
      hasHand: true,
      cursor: this.visualCursor,
      gesture: this.activeGesture,
      isDrawing: this.isDrawing,
      strokeJustStarted: !prevDrawing && this.isDrawing,
      strokeJustEnded: prevDrawing && !this.isDrawing,
    };
  }

  public appendStrokePoint(stroke: Vec2[], pt: Vec2): void {
    const n = stroke.length;
    if (n === 0) {
      stroke.push({ x: pt.x, y: pt.y });
      return;
    }
    const last = stroke[n - 1];
    const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
    if (dist < 0.0028) return;

    stroke.push({ x: pt.x, y: pt.y });

    // Online 3-point Laplacian smoothing for zero micro-jaggedness
    if (stroke.length >= 3) {
      const a = stroke[stroke.length - 3];
      const b = stroke[stroke.length - 2];
      const c = stroke[stroke.length - 1];
      b.x = b.x * 0.58 + (a.x + c.x) * 0.21;
      b.y = b.y * 0.58 + (a.y + c.y) * 0.21;
    }
  }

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

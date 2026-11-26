import type { TelemetryFrame, Vec2, VideoViewport } from '../types';

/**
 * Industry-standard One-Euro adaptive low-pass filter (Casiez et al.).
 * Eliminates micro-jitter when still while preserving instant zero-lag tracking during fast motion.
 */
class OneEuro1D {
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev: number | null = null;

  constructor(
    private readonly minCutoff = 1.6,
    private readonly beta = 0.018,
    private readonly dCutoff = 1.0
  ) {}

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  public filter(x: number, tSec: number): number {
    if (this.xPrev === null || this.tPrev === null) {
      this.xPrev = x;
      this.tPrev = tSec;
      return x;
    }
    const dt = Math.max(0.004, Math.min(0.1, tSec - this.tPrev));
    const dx = (x - this.xPrev) / dt;
    const edX = this.dxPrev + this.alpha(this.dCutoff, dt) * (dx - this.dxPrev);
    const cutoff = this.minCutoff + this.beta * Math.abs(edX);
    const filtered = this.xPrev + this.alpha(cutoff, dt) * (x - this.xPrev);

    this.xPrev = filtered;
    this.dxPrev = edX;
    this.tPrev = tSec;
    return filtered;
  }

  public reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }
}

class OneEuroVec2 {
  private readonly fx: OneEuro1D;
  private readonly fy: OneEuro1D;

  constructor(minCutoff = 1.6, beta = 0.018) {
    this.fx = new OneEuro1D(minCutoff, beta);
    this.fy = new OneEuro1D(minCutoff, beta);
  }

  public filter(p: Vec2, tSec: number): Vec2 {
    return {
      x: this.fx.filter(p.x, tSec),
      y: this.fy.filter(p.y, tSec),
    };
  }
}

export interface AnatomicalRig {
  sL: Vec2;
  sR: Vec2;
  eL: Vec2 | null;
  eR: Vec2 | null;
  wL: Vec2 | null;
  wR: Vec2 | null;
  visHL: Vec2 | null;
  visHR: Vec2 | null;
  shMid: Vec2;
  shoulderW: number;
  shAngle: number;
  shoulderZDiff: number;
  /** Exact detached neck top (strictly below chin/jawline) */
  neckTop: Vec2;
  /** Exact sternal notch / lower collar anchor */
  neckBot: Vec2;
  /** Live measured neck half-width in pixels (scanned from BodyMaskEngine!) */
  neckHalfW: number;
  headRollRad: number;
  headYawRad: number;
}

/**
 * High-precision Pose Alignment & Adaptive Rigging Engine.
 * Combines One-Euro velocity-adaptive landmark stabilization with real-time
 * BodyMaskEngine horizontal edge scanning to measure the exact pixel width and
 * center of the user's neck and torso in any posture.
 */
export class AlignmentEngine {
  private readonly fSL = new OneEuroVec2(1.8, 0.02);
  private readonly fSR = new OneEuroVec2(1.8, 0.02);
  private readonly fEL = new OneEuroVec2(2.0, 0.025);
  private readonly fER = new OneEuroVec2(2.0, 0.025);
  private readonly fWL = new OneEuroVec2(2.2, 0.03);
  private readonly fWR = new OneEuroVec2(2.2, 0.03);
  private readonly fNeckTop = new OneEuroVec2(1.8, 0.022);
  private readonly fNeckBot = new OneEuroVec2(1.6, 0.018);
  private readonly fNeckHalfW = new OneEuro1D(1.4, 0.012);

  private maskReadCanvas: HTMLCanvasElement;
  private maskReadCtx: CanvasRenderingContext2D;

  constructor() {
    this.maskReadCanvas = document.createElement('canvas');
    this.maskReadCanvas.width = 128;
    this.maskReadCanvas.height = 72;
    const ctx = this.maskReadCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to create mask probe context');
    this.maskReadCtx = ctx;
  }

  /**
   * Probes the live BodyMaskEngine alpha canvas horizontally at the neck midpoint
   * to measure the user's TRUE pixel neck edges & width in real time.
   */
  private probeNeckFromMask(
    bodyMask: HTMLCanvasElement | null,
    vp: VideoViewport,
    neckMid: Vec2,
    fallbackHalfW: number
  ): { centerX: number; halfW: number } {
    if (!bodyMask) return { centerX: neckMid.x, halfW: fallbackHalfW };

    const mw = this.maskReadCanvas.width;
    const mh = this.maskReadCanvas.height;
    this.maskReadCtx.clearRect(0, 0, mw, mh);
    this.maskReadCtx.drawImage(bodyMask, 0, 0, mw, mh);

    const normX = (neckMid.x - vp.dx) / vp.drawW;
    const normY = (neckMid.y - vp.dy) / vp.drawH;
    const px = Math.round(normX * mw);
    const py = Math.round(normY * mh);
    if (px < 2 || px >= mw - 2 || py < 1 || py >= mh - 1) {
      return { centerX: neckMid.x, halfW: fallbackHalfW };
    }

    const row = this.maskReadCtx.getImageData(0, py, mw, 1).data;
    if (row[px * 4 + 3] < 100) {
      return { centerX: neckMid.x, halfW: fallbackHalfW };
    }

    let left = px;
    while (left > 1 && row[left * 4 + 3] >= 110) left--;
    let right = px;
    while (right < mw - 2 && row[right * 4 + 3] >= 110) right++;

    const measuredLeftX = vp.dx + (left / mw) * vp.drawW;
    const measuredRightX = vp.dx + (right / mw) * vp.drawW;
    const measuredHalfW = (measuredRightX - measuredLeftX) * 0.5;
    const measuredCenterX = (measuredLeftX + measuredRightX) * 0.5;

    // Clamp to realistic anatomical neck bounds so collars/hair never blow up width
    const minW = fallbackHalfW * 0.62;
    const maxW = fallbackHalfW * 1.45;
    if (measuredHalfW < minW || measuredHalfW > maxW) {
      return { centerX: neckMid.x, halfW: Math.max(minW, Math.min(maxW, measuredHalfW)) };
    }

    return { centerX: measuredCenterX, halfW: measuredHalfW };
  }

  public solve(frame: TelemetryFrame, vp: VideoViewport): AnatomicalRig | null {
    if (!frame.pose.detected || frame.pose.landmarks.length < 25) return null;

    const tSec = frame.timestamp * 0.001;
    const lm = frame.pose.landmarks;
    const proj = (i: number): Vec2 | null => {
      const p = lm[i];
      if (!p || p.x < -0.25 || p.x > 1.25 || p.y < -0.25 || p.y > 1.35) return null;
      return { x: vp.dx + p.x * vp.drawW, y: vp.dy + p.y * vp.drawH };
    };
    const inViewport = (i: number): Vec2 | null => {
      const p = lm[i];
      if (!p || p.x < 0.02 || p.x > 0.98 || p.y < 0.02 || p.y > 0.96) return null;
      return { x: vp.dx + p.x * vp.drawW, y: vp.dy + p.y * vp.drawH };
    };

    const rawSL = proj(11);
    const rawSR = proj(12);
    if (!rawSL || !rawSR) return null;

    const sL = this.fSL.filter(rawSL, tSec);
    const sR = this.fSR.filter(rawSR, tSec);

    const rawEL = proj(13);
    const rawER = proj(14);
    const rawWL = proj(15);
    const rawWR = proj(16);

    const eL = rawEL ? this.fEL.filter(rawEL, tSec) : null;
    const eR = rawER ? this.fER.filter(rawER, tSec) : null;
    const wL = rawWL ? this.fWL.filter(rawWL, tSec) : null;
    const wR = rawWR ? this.fWR.filter(rawWR, tSec) : null;

    const visHL = inViewport(23);
    const visHR = inViewport(24);

    const shoulderW = Math.max(64, Math.hypot(sR.x - sL.x, sR.y - sL.y));
    const shMid: Vec2 = { x: (sL.x + sR.x) * 0.5, y: (sL.y + sR.y) * 0.5 };
    const shAngle = Math.atan2(sR.y - sL.y, sR.x - sL.x);
    const downX = -Math.sin(shAngle);
    const downY = Math.cos(shAngle);

    // Exact chin/head-base anchor (works in any head tilt, even tilted back!)
    const pEarL = proj(7);
    const pEarR = proj(8);
    const pMouthL = proj(9);
    const pMouthR = proj(10);

    let headBase: Vec2;
    if (frame.face.detected && frame.face.landmarks[152]) {
      headBase = {
        x: vp.dx + frame.face.landmarks[152].x * vp.drawW,
        y: vp.dy + frame.face.landmarks[152].y * vp.drawH,
      };
    } else if (pMouthL && pMouthR) {
      headBase = {
        x: (pMouthL.x + pMouthR.x) * 0.5 + downX * shoulderW * 0.08,
        y: (pMouthL.y + pMouthR.y) * 0.5 + downY * shoulderW * 0.08,
      };
    } else if (pEarL && pEarR) {
      headBase = {
        x: (pEarL.x + pEarR.x) * 0.5 + downX * shoulderW * 0.16,
        y: (pEarL.y + pEarR.y) * 0.5 + downY * shoulderW * 0.16,
      };
    } else {
      headBase = {
        x: shMid.x - downX * shoulderW * 0.34,
        y: shMid.y - downY * shoulderW * 0.34,
      };
    }

    // Crisp visual detachment gap below chin (matches Detached Neck Biometric HUD reference!)
    const lerpPt = (a: Vec2, b: Vec2, t: number): Vec2 => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });

    const rawNeckTop = lerpPt(headBase, shMid, 0.22);
    const rawNeckBot = lerpPt(headBase, shMid, 1.06);
    const neckTop = this.fNeckTop.filter(rawNeckTop, tSec);
    const neckBot = this.fNeckBot.filter(rawNeckBot, tSec);

    // Measure live neck width & center from BodyMaskEngine at upper-mid neck
    const probePt = lerpPt(neckTop, neckBot, 0.36);
    const probed = this.probeNeckFromMask(frame.bodyMask, vp, probePt, shoulderW * 0.145);
    const neckHalfW = this.fNeckHalfW.filter(probed.halfW, tSec);

    // Gently pull neck top/bot X toward the true measured neck center for dead-on alignment
    const centerDelta = (probed.centerX - probePt.x) * 0.45;
    const alignedNeckTop = { x: neckTop.x + centerDelta, y: neckTop.y };
    const alignedNeckBot = { x: neckBot.x + centerDelta * 0.5, y: neckBot.y };

    const headRollRad = frame.face.detected ? (frame.face.rollDeg * Math.PI) / 180 : shAngle;
    const headYawRad = frame.face.detected ? (frame.face.yawDeg * Math.PI) / 180 : 0;
    const shoulderZDiff = (lm[12]?.z ?? 0) - (lm[11]?.z ?? 0);

    return {
      sL,
      sR,
      eL,
      eR,
      wL,
      wR,
      visHL,
      visHR,
      shMid,
      shoulderW,
      shAngle,
      shoulderZDiff,
      neckTop: alignedNeckTop,
      neckBot: alignedNeckBot,
      neckHalfW,
      headRollRad,
      headYawRad,
    };
  }
}

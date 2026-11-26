import { Delaunay } from 'd3-delaunay';
import type {
  DetectedEntity,
  GeometryLayerOptions,
  TelemetryFrame,
  Vec2,
  VideoViewport,
} from '../types';
import { PHI } from '../math/metrics';
import {
  drawAlignedMobiusStrip,
  drawContinuousSquareSpiral,
  drawStellatedDodecahedron,
  drawTrefoilKnot,
} from './mathSculptures';

const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';
const OBSIDIAN_HALO = 'rgba(12, 13, 14, 0.58)';
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));

const BIOMETRIC_FACE_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127,
  162, 21, 54, 103, 67, 109, 33, 133, 159, 145, 160, 158, 362, 263, 386, 374,
  385, 387, 1, 4, 6, 168, 197, 195, 5, 98, 327, 61, 291, 13, 14, 78, 308,
  70, 105, 107, 336, 296, 300, 50, 280, 205, 425, 199,
];

interface TrailPoint {
  x: number;
  y: number;
  bornAt: number;
}

interface ConstellationNode {
  x: number;
  y: number;
  kind: 'human' | 'hand' | 'object' | 'animal';
}

export class GeometryLayerRenderer {
  private trails: TrailPoint[][] = [[], []];

  private projX(nx: number, vp: VideoViewport): number {
    return vp.dx + nx * vp.drawW;
  }

  private projY(ny: number, vp: VideoViewport): number {
    return vp.dy + ny * vp.drawH;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame,
    options: GeometryLayerOptions
  ): void {
    const tSec = frame.timestamp * 0.001;

    if (options.vectorField) {
      this.drawVectorField(ctx, vp, frame);
    }

    if (options.bodyPatterns) {
      this.drawBodySacredGeometry(ctx, vp, frame, tSec);
      this.drawHandSacredMandalas(ctx, vp, frame, tSec);
      this.drawOralGeometry(ctx, vp, frame, tSec);
    }

    if (options.faceWeb && frame.face.detected) {
      this.drawBiometricFaceWeb(ctx, vp, frame);
    }

    if ((options.faceWeb || options.bodyPatterns) && frame.pose.detected) {
      this.drawNeckCollarSpiderWeb(ctx, vp, frame);
    }

    if (options.goldenSpiral && frame.face.detected && frame.face.faceBounds) {
      this.drawGoldenSpiralOverlay(ctx, vp, frame.face.faceBounds);
    }

    if (options.objectPatterns && frame.entities.length > 0) {
      for (const ent of frame.entities) {
        if (ent.category === 'human' && ent.index === 1 && (frame.face.detected || frame.pose.detected)) {
          continue;
        }
        this.drawEntityPattern(ctx, vp, ent, tSec);
      }
    }

    if (options.constellation) {
      this.drawHarmonicConstellation(ctx, vp, frame);
    }

    if (options.handTrails) {
      this.updateAndDrawTrails(ctx, vp, frame);
    }
  }

  private drawBiometricFaceWeb(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    const lm = frame.face.landmarks;
    const pts: [number, number][] = [];
    for (const idx of BIOMETRIC_FACE_INDICES) {
      const p = lm[idx];
      if (p) pts.push([this.projX(p.x, vp), this.projY(p.y, vp)]);
    }
    if (pts.length < 10) return;

    const faceW = frame.face.faceBounds
      ? frame.face.faceBounds.w * vp.drawW
      : vp.drawW * 0.22;
    const maxEdge = faceW * 0.42;

    const delaunay = Delaunay.from(pts);
    const { triangles } = delaunay;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < triangles.length; i += 3) {
      const a = pts[triangles[i]];
      const b = pts[triangles[i + 1]];
      const c = pts[triangles[i + 2]];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= maxEdge) {
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      if (Math.hypot(b[0] - c[0], b[1] - c[1]) <= maxEdge) {
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
      }
      if (Math.hypot(c[0] - a[0], c[1] - a[1]) <= maxEdge) {
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(a[0], a[1]);
      }
    }

    ctx.strokeStyle = OBSIDIAN_HALO;
    ctx.lineWidth = 1.85;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(239, 236, 228, 0.44)';
    ctx.lineWidth = 0.78;
    ctx.stroke();

    const meridian = [10, 168, 6, 1, 13, 14, 152];
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.65)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    meridian.forEach((idx, k) => {
      const p = lm[idx];
      if (!p) return;
      const x = this.projX(p.x, vp);
      const y = this.projY(p.y, vp);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = IVORY;
    for (const [px, py] of pts) {
      ctx.beginPath();
      ctx.arc(px, py, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const eye of [frame.face.leftEyeCenter, frame.face.rightEyeCenter]) {
      const ex = this.projX(eye.x, vp);
      const ey = this.projY(eye.y, vp);
      ctx.strokeStyle = 'rgba(92, 155, 138, 0.75)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(ex, ey, 8.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Seamless geodesic spider-web spanning from the lower jawline/chin down the neck
   * and fanning out across the trapezius, collarbone, and upper chest — matching the
   * exact architectural craft of the Biometric Face Web.
   */
  private drawNeckCollarSpiderWeb(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    const poseLm = frame.pose.landmarks;
    if (poseLm.length < 25) return;

    const okPose = (i: number): Vec2 | null => {
      const p = poseLm[i];
      if (!p || p.x < -0.25 || p.x > 1.25 || p.y < -0.25 || p.y > 1.35) return null;
      return { x: this.projX(p.x, vp), y: this.projY(p.y, vp) };
    };

    const sL = okPose(11);
    const sR = okPose(12);
    if (!sL || !sR) return;

    const shoulderW = Math.max(64, Math.hypot(sR.x - sL.x, sR.y - sL.y));
    const shMid: Vec2 = { x: (sL.x + sR.x) * 0.5, y: (sL.y + sR.y) * 0.5 };
    const shAngle = Math.atan2(sR.y - sL.y, sR.x - sL.x);

    // Orthogonal right (along shoulders) and down (into torso) unit vectors
    const rightX = Math.cos(shAngle);
    const rightY = Math.sin(shAngle);
    const downX = -Math.sin(shAngle);
    const downY = Math.cos(shAngle);

    const pts: [number, number][] = [];

    // 1. Top row: stitch directly to lower jawline landmarks of Face Web when available
    let chinPt: Vec2;
    const faceLm = frame.face.landmarks;
    const jawIndices = [136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365];
    if (frame.face.detected && faceLm.length > 400) {
      for (const idx of jawIndices) {
        const p = faceLm[idx];
        if (p) pts.push([this.projX(p.x, vp), this.projY(p.y, vp)]);
      }
      chinPt = { x: this.projX(faceLm[152].x, vp), y: this.projY(faceLm[152].y, vp) };
    } else {
      chinPt = {
        x: shMid.x - downX * shoulderW * 0.28,
        y: shMid.y - downY * shoulderW * 0.28,
      };
      for (let i = -3; i <= 3; i++) {
        const u = i / 3;
        pts.push([
          chinPt.x + rightX * u * shoulderW * 0.16 - downX * Math.abs(u) * shoulderW * 0.04,
          chinPt.y + rightY * u * shoulderW * 0.16 - downY * Math.abs(u) * shoulderW * 0.04,
        ]);
      }
    }

    // Sternal notch sits slightly below shoulder midpoint
    const sternalNotch: Vec2 = {
      x: shMid.x + downX * shoulderW * 0.06,
      y: shMid.y + downY * shoulderW * 0.06,
    };

    const lerpPt = (a: Vec2, b: Vec2, t: number): Vec2 => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });

    // 2. Two curved anatomical neck rings (t = 0.35 and t = 0.68 between chin & sternal notch)
    const neckSpecs = [
      { t: 0.34, halfW: shoulderW * 0.155, count: 5, dip: shoulderW * 0.02 },
      { t: 0.68, halfW: shoulderW * 0.195, count: 7, dip: shoulderW * 0.035 },
    ];
    for (const ring of neckSpecs) {
      const c = lerpPt(chinPt, sternalNotch, ring.t);
      for (let i = 0; i < ring.count; i++) {
        const u = (i / (ring.count - 1)) * 2 - 1; // -1..1
        const curveDip = (1 - u * u) * ring.dip;
        pts.push([
          c.x + rightX * u * ring.halfW + downX * curveDip,
          c.y + rightY * u * ring.halfW + downY * curveDip,
        ]);
      }
    }

    // 3. Clavicle & upper-chest yoke rings fanning cleanly across below-neck collar region
    const collarSpecs = [
      { drop: shoulderW * 0.03, halfW: shoulderW * 0.34, count: 9, arch: shoulderW * 0.06 },
      { drop: shoulderW * 0.13, halfW: shoulderW * 0.39, count: 9, arch: shoulderW * 0.075 },
      { drop: shoulderW * 0.22, halfW: shoulderW * 0.31, count: 7, arch: shoulderW * 0.055 },
    ];
    for (const row of collarSpecs) {
      const baseX = shMid.x + downX * row.drop;
      const baseY = shMid.y + downY * row.drop;
      for (let i = 0; i < row.count; i++) {
        const u = (i / (row.count - 1)) * 2 - 1;
        const droop = (1 - u * u) * row.arch;
        pts.push([
          baseX + rightX * u * row.halfW + downX * droop,
          baseY + rightY * u * row.halfW + downY * droop,
        ]);
      }
    }

    if (pts.length < 10) return;

    const maxEdge = shoulderW * 0.25;
    const delaunay = Delaunay.from(pts);
    const { triangles } = delaunay;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < triangles.length; i += 3) {
      const a = pts[triangles[i]];
      const b = pts[triangles[i + 1]];
      const c = pts[triangles[i + 2]];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= maxEdge) {
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      if (Math.hypot(b[0] - c[0], b[1] - c[1]) <= maxEdge) {
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
      }
      if (Math.hypot(c[0] - a[0], c[1] - a[1]) <= maxEdge) {
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(a[0], a[1]);
      }
    }

    // Exact same two-tier spider-web drafting finish as the Face Web
    ctx.strokeStyle = OBSIDIAN_HALO;
    ctx.lineWidth = 1.85;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(239, 236, 228, 0.44)';
    ctx.lineWidth = 0.78;
    ctx.stroke();

    // Subtle warm ochre central throat-to-sternum meridian continuing from Face Web
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.62)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(chinPt.x, chinPt.y);
    ctx.lineTo(sternalNotch.x + downX * shoulderW * 0.19, sternalNotch.y + downY * shoulderW * 0.19);
    ctx.stroke();

    // Glowing micro-nodes at spider-web intersections
    ctx.fillStyle = IVORY;
    for (const [px, py] of pts) {
      ctx.beginPath();
      ctx.arc(px, py, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Full-body & full-arm pose-locked mathematical sculpture ensemble:
   * - Every sculpture is anchored to its anatomical bone segment's midpoint, length,
   *   and orientation angle so it scales generously, stays aligned in any pose,
   *   and never overlaps or leaves arms bare.
   */
  private drawBodySacredGeometry(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame,
    tSec: number
  ): void {
    if (!frame.pose.detected || frame.pose.landmarks.length < 25) return;
    const lm = frame.pose.landmarks;
    const ok = (i: number): Vec2 | null => {
      const p = lm[i];
      if (!p || p.x < -0.25 || p.x > 1.25 || p.y < -0.25 || p.y > 1.35) return null;
      return { x: this.projX(p.x, vp), y: this.projY(p.y, vp) };
    };

    const sL = ok(11);
    const sR = ok(12);
    const eL = ok(13);
    const eR = ok(14);
    const wL = ok(15);
    const wR = ok(16);
    const hL = ok(23);
    const hR = ok(24);
    if (!sL || !sR) return;

    const shoulderW = Math.max(64, Math.hypot(sR.x - sL.x, sR.y - sL.y));
    const shMid: Vec2 = { x: (sL.x + sR.x) * 0.5, y: (sL.y + sR.y) * 0.5 };
    const shAngle = Math.atan2(sR.y - sL.y, sR.x - sL.x);

    const downX = -Math.sin(shAngle);
    const downY = Math.cos(shAngle);

    const hipMid: Vec2 =
      hL && hR
        ? { x: (hL.x + hR.x) * 0.5, y: (hL.y + hR.y) * 0.5 }
        : {
            x: shMid.x + downX * shoulderW * 1.32,
            y: shMid.y + downY * shoulderW * 1.32,
          };

    const torsoLen = Math.max(shoulderW * 0.95, Math.hypot(hipMid.x - shMid.x, hipMid.y - shMid.y));
    const lerpPt = (a: Vec2, b: Vec2, t: number): Vec2 => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });

    // 0. Delicate structural alignment chords threading all zones into one unified piece
    ctx.save();
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.28)';
    ctx.lineWidth = 0.75;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(sL.x, sL.y); ctx.lineTo(sR.x, sR.y);
    ctx.moveTo(shMid.x, shMid.y); ctx.lineTo(hipMid.x, hipMid.y);
    if (eL) { ctx.moveTo(sL.x, sL.y); ctx.lineTo(eL.x, eL.y); }
    if (eL && wL) { ctx.moveTo(eL.x, eL.y); ctx.lineTo(wL.x, wL.y); }
    if (eR) { ctx.moveTo(sR.x, sR.y); ctx.lineTo(eR.x, eR.y); }
    if (eR && wR) { ctx.moveTo(eR.x, eR.y); ctx.lineTo(wR.x, wR.y); }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 1. Center Chest (36% down torso) — Generous 3D Small Stellated Dodecahedron {5/2, 5}
    const chestCenter = lerpPt(shMid, hipMid, 0.36);
    const yawRad = frame.face.detected ? ((frame.face.yawDeg * Math.PI) / 180) * 0.4 : 0;
    drawStellatedDodecahedron(
      ctx,
      chestCenter.x,
      chestCenter.y,
      Math.min(shoulderW * 0.46, torsoLen * 0.34),
      tSec,
      yawRad,
      shAngle
    );

    // 2. Lower Torso / Waist Belt (78% down torso) — Horizontal Pose-Locked 3D Möbius Strip
    const waistCenter = lerpPt(shMid, hipMid, 0.78);
    drawAlignedMobiusStrip(
      ctx,
      waistCenter.x,
      waistCenter.y,
      shoulderW * 0.46,
      shoulderW * 0.095,
      shAngle,
      tSec,
      0.34
    );

    // 3. Upper Arms (Shoulder -> Elbow) — Two Bone-Aligned Continuous Square Spirals per arm
    const drawUpperArmSpirals = (sh: Vec2, el: Vec2 | null, dir: number) => {
      if (!el) {
        drawContinuousSquareSpiral(ctx, sh.x, sh.y, shoulderW * 0.30, shAngle, tSec, dir);
        return;
      }
      const armLen = Math.hypot(el.x - sh.x, el.y - sh.y);
      const armAng = Math.atan2(el.y - sh.y, el.x - sh.x);
      const s1 = Math.max(40, Math.min(shoulderW * 0.32, armLen * 0.44));
      const s2 = s1 * 0.82;
      const p1 = lerpPt(sh, el, 0.24);
      const p2 = lerpPt(sh, el, 0.68);
      drawContinuousSquareSpiral(ctx, p1.x, p1.y, s1, armAng, tSec, dir);
      drawContinuousSquareSpiral(ctx, p2.x, p2.y, s2, armAng, tSec, -dir);
    };
    drawUpperArmSpirals(sL, eL, 1);
    drawUpperArmSpirals(sR, eR, -1);

    // 4. Elbows — Pose-Aligned 3D Trefoil Torus Knots (2, 3)
    const drawElbowKnot = (sh: Vec2, el: Vec2 | null, wr: Vec2 | null, phase: number) => {
      if (!el) return;
      const a1 = Math.atan2(sh.y - el.y, sh.x - el.x);
      const a2 = wr ? Math.atan2(wr.y - el.y, wr.x - el.x) : a1 + Math.PI;
      const bisect = (a1 + a2) * 0.5;
      drawTrefoilKnot(ctx, el.x, el.y, shoulderW * 0.23, tSec, bisect, phase);
    };
    drawElbowKnot(sL, eL, wL, 0);
    drawElbowKnot(sR, eR, wR, Math.PI);

    // 5. Forearms (Elbow -> Wrist) — Elongated Pose-Locked 3D Möbius Ribbons bridging to Hands
    const drawForearmRibbon = (el: Vec2 | null, wr: Vec2 | null, phaseShift: number) => {
      if (!el || !wr) return;
      const len = Math.hypot(wr.x - el.x, wr.y - el.y);
      if (len < 34) return;
      const mid = lerpPt(el, wr, 0.5);
      const ang = Math.atan2(wr.y - el.y, wr.x - el.x);
      drawAlignedMobiusStrip(
        ctx,
        mid.x,
        mid.y,
        len * 0.40,
        Math.max(14, shoulderW * 0.068),
        ang,
        tSec + phaseShift,
        0.28
      );
    };
    drawForearmRibbon(eL, wL, 0);
    drawForearmRibbon(eR, wR, 1.8);
  }

  /**
   * Renders sacred radial mandalas & golden phyllotaxis spirals over each palm
   * plus geometric fingertip diamonds (replacing skeleton lines in Geometry mode).
   */
  private drawHandSacredMandalas(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame,
    tSec: number
  ): void {
    const tipIndices = [4, 8, 12, 16, 20];

    for (const hand of frame.hands) {
      const cx = this.projX(hand.palmCenter.x, vp);
      const cy = this.projY(hand.palmCenter.y, vp);
      const wrist = hand.landmarks[0];
      const midTip = hand.landmarks[12];
      const palmR =
        wrist && midTip
          ? Math.max(
              28,
              Math.hypot(
                (midTip.x - wrist.x) * vp.drawW,
                (midTip.y - wrist.y) * vp.drawH
              ) * 0.34
            )
          : 38;

      ctx.save();
      // Concentric Fibonacci palm rings
      for (const mult of [1.0, 0.618, 0.382]) {
        ctx.strokeStyle = OBSIDIAN_HALO;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(cx, cy, palmR * mult, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = mult === 1.0 ? CELADON : 'rgba(239, 236, 228, 0.55)';
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }

      // Rotating 5-fold golden pentagram inscribed in palm
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.72)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) {
        const idx = (i * 2) % 5;
        const a = (idx * Math.PI * 2) / 5 + tSec * 0.35;
        const px = cx + Math.cos(a) * palmR * 0.95;
        const py = cy + Math.sin(a) * palmR * 0.95;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Delicate geometric orbits at each fingertip
      for (const ti of tipIndices) {
        const p = hand.landmarks[ti];
        if (!p) continue;
        const fx = this.projX(p.x, vp);
        const fy = this.projY(p.y, vp);

        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = CARMINE;
        ctx.beginPath();
        ctx.arc(fx, fy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /**
   * Renders a living concentric parabolic / vesica harmonic wave over the mouth
   * whenever the mouth opens or the tongue is extended.
   */
  private drawOralGeometry(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame,
    tSec: number
  ): void {
    if (!frame.face.detected) return;
    const m = frame.face.mouth;
    if (!m.isMouthOpen && !m.isTongueOut) return;

    const cx = this.projX(m.mouthCenter.x, vp);
    const cy = this.projY(m.mouthCenter.y, vp);
    const lX = this.projX(m.leftCorner.x, vp);
    const rX = this.projX(m.rightCorner.x, vp);
    const mouthW = Math.max(24, Math.abs(rX - lX));
    const amp = m.isTongueOut ? mouthW * 0.72 : mouthW * (0.28 + m.mar * 0.5);

    ctx.save();
    // Concentric parabolic arches mirroring tongue / oral curvature
    for (let k = 1; k <= 3; k++) {
      const wScale = 0.55 + k * 0.22;
      const hScale = amp * (0.45 + k * 0.26);
      const pulse = 1 + Math.sin(tSec * 4 - k) * 0.05;

      ctx.strokeStyle =
        m.isTongueOut
          ? `rgba(217, 78, 42, ${(0.88 - k * 0.2).toFixed(2)})`
          : `rgba(200, 162, 90, ${(0.75 - k * 0.18).toFixed(2)})`;
      ctx.lineWidth = 1.25 - k * 0.2;
      ctx.beginPath();
      ctx.moveTo(cx - mouthW * 0.5 * wScale, cy);
      ctx.quadraticCurveTo(cx, cy + hScale * pulse, cx + mouthW * 0.5 * wScale, cy);
      ctx.stroke();
    }

    if (m.isTongueOut) {
      // Sacred vesica oval over extended tongue
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(cx, cy + amp * 0.36, mouthW * 0.26, amp * 0.44, 0, 0, Math.PI * 2);
      ctx.stroke();

      this.drawMicroTag(ctx, cx - 44, cy + amp * 0.95 + 14, 'TONGUE · PARABOLIC ARCH', CARMINE);
    }
    ctx.restore();
  }

  private drawEntityPattern(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    ent: DetectedEntity,
    tSec: number
  ): void {
    const x = this.projX(ent.box.x, vp);
    const y = this.projY(ent.box.y, vp);
    const w = ent.box.w * vp.drawW;
    const h = ent.box.h * vp.drawH;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.46;

    ctx.save();
    const cLen = Math.min(14, Math.min(w, h) * 0.22);
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + cLen); ctx.lineTo(x, y); ctx.lineTo(x + cLen, y);
    ctx.moveTo(x + w - cLen, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cLen);
    ctx.moveTo(x, y + h - cLen); ctx.lineTo(x, y + h); ctx.lineTo(x + cLen, y + h);
    ctx.moveTo(x + w - cLen, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - cLen);
    ctx.stroke();

    let patternTag = '';
    if (ent.pattern === 'golden-grid') {
      patternTag = 'GOLDEN ARMATURE φ';
      this.drawGoldenArmature(ctx, x, y, w, h);
    } else if (ent.pattern === 'phyllotaxis') {
      patternTag = 'PHYLLOTAXIS 137.5°';
      this.drawPhyllotaxis(ctx, cx, cy, r, tSec);
    } else if (ent.pattern === 'vesica') {
      patternTag = 'SEED OF LIFE';
      this.drawSeedOfLife(ctx, cx, cy, r, tSec);
    } else if (ent.pattern === 'honeycomb') {
      patternTag = 'HEX LATTICE';
      this.drawHoneycomb(ctx, x, y, w, h, 'rgba(92, 155, 138, 0.55)');
    } else {
      patternTag = 'PLATONIC OCTAHEDRON';
      this.drawPlatonicWireframe(ctx, cx, cy, r, tSec);
    }

    const accent = ent.category === 'animal' ? CELADON : ent.category === 'human' ? IVORY : OCHRE;
    this.drawMicroTag(ctx, x, Math.max(24, y - 6), `${ent.displayName} · ${patternTag}`, accent);
    ctx.restore();
  }

  private drawMicroTag(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    borderColor: string
  ): void {
    ctx.save();
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    const textW = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(12, 13, 14, 0.82)';
    ctx.fillRect(x, y - 13, textW + 12, 16);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 0.75;
    ctx.strokeRect(x, y - 13, textW + 12, 16);
    ctx.fillStyle = IVORY;
    ctx.fillText(text, x + 6, y - 2);
    ctx.restore();
  }

  private drawGoldenArmature(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const phiInv = 1 / PHI;
    const gx1 = x + w * (1 - phiInv);
    const gx2 = x + w * phiInv;
    const gy1 = y + h * (1 - phiInv);
    const gy2 = y + h * phiInv;

    ctx.save();
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.68)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + w, y + h);
    ctx.moveTo(x + w, y); ctx.lineTo(x, y + h);
    ctx.moveTo(gx1, y); ctx.lineTo(gx1, y + h);
    ctx.moveTo(gx2, y); ctx.lineTo(gx2, y + h);
    ctx.moveTo(x, gy1); ctx.lineTo(x + w, gy1);
    ctx.moveTo(x, gy2); ctx.lineTo(x + w, gy2);
    ctx.stroke();

    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, gy1);
    ctx.lineTo(gx2, y + h * 0.5);
    ctx.lineTo(x + w * 0.5, gy2);
    ctx.lineTo(gx1, y + h * 0.5);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private drawPhyllotaxis(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    tSec: number
  ): void {
    const count = 44;
    const c = radius / Math.sqrt(count);
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 155, 138, 0.45)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    for (let n = 1; n <= count; n++) {
      const r = c * Math.sqrt(n);
      const theta = n * GOLDEN_ANGLE_RAD + tSec * 0.18;
      const px = cx + r * Math.cos(theta);
      const py = cy + r * Math.sin(theta);

      ctx.fillStyle = n % 5 === 0 ? OCHRE : CELADON;
      ctx.beginPath();
      ctx.arc(px, py, 1.3 + (n / count) * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSeedOfLife(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    tSec: number
  ): void {
    const subR = radius * 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.58)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, subR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(200, 162, 90, 0.65)';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + tSec * 0.12;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * subR, cy + Math.sin(a) * subR, subR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHoneycomb(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    strokeStyle: string
  ): void {
    const hexR = Math.max(12, Math.min(24, Math.min(w, h) * 0.12));
    const dx = hexR * 1.5;
    const dy = hexR * Math.sqrt(3);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4));
    ctx.clip();

    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    let col = 0;
    for (let hx = x - hexR; hx < x + w + hexR; hx += dx, col++) {
      const yOffset = col % 2 === 0 ? 0 : dy * 0.5;
      for (let hy = y - hexR + yOffset; hy < y + h + hexR; hy += dy) {
        for (let s = 0; s < 6; s++) {
          const a = (s * Math.PI) / 3;
          const vx = hx + hexR * Math.cos(a);
          const vy = hy + hexR * Math.sin(a);
          if (s === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawPlatonicWireframe(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    tSec: number
  ): void {
    const verts: [number, number, number][] = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    ];
    const edges: [number, number][] = [
      [0, 2], [0, 3], [0, 4], [0, 5],
      [1, 2], [1, 3], [1, 4], [1, 5],
      [2, 4], [4, 3], [3, 5], [5, 2],
    ];

    const ay = tSec * 0.55;
    const ax = 0.48 + Math.sin(tSec * 0.35) * 0.18;
    const cosY = Math.cos(ay);
    const sinY = Math.sin(ay);
    const cosX = Math.cos(ax);
    const sinX = Math.sin(ax);

    const projected = verts.map(([vx, vy, vz]) => {
      const x1 = vx * cosY - vz * sinY;
      const z1 = vx * sinY + vz * cosY;
      const y2 = vy * cosX - z1 * sinX;
      return [cx + x1 * radius, cy + y2 * radius] as [number, number];
    });

    ctx.save();
    ctx.strokeStyle = OBSIDIAN_HALO;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (const [a, b] of edges) {
      ctx.moveTo(projected[a][0], projected[a][1]);
      ctx.lineTo(projected[b][0], projected[b][1]);
    }
    ctx.stroke();

    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 1.05;
    ctx.stroke();

    ctx.fillStyle = CARMINE;
    for (const [px, py] of projected) {
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHarmonicConstellation(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    const nodes: ConstellationNode[] = [];

    if (frame.face.detected && frame.face.faceBounds) {
      const b = frame.face.faceBounds;
      nodes.push({
        x: this.projX(b.x + b.w * 0.5, vp),
        y: this.projY(b.y + b.h * 0.5, vp),
        kind: 'human',
      });
    }

    for (const hand of frame.hands) {
      nodes.push({
        x: this.projX(hand.palmCenter.x, vp),
        y: this.projY(hand.palmCenter.y, vp),
        kind: 'hand',
      });
    }

    for (const ent of frame.entities) {
      if (ent.category === 'human' && ent.index === 1 && frame.face.detected) continue;
      nodes.push({
        x: this.projX(ent.box.x + ent.box.w * 0.5, vp),
        y: this.projY(ent.box.y + ent.box.h * 0.5, vp),
        kind: ent.category,
      });
    }

    if (nodes.length < 2) return;

    const visited = new Array<boolean>(nodes.length).fill(false);
    visited[0] = true;
    const mstEdges: [ConstellationNode, ConstellationNode, number][] = [];

    for (let step = 0; step < nodes.length - 1; step++) {
      let bestDist = Infinity;
      let bestU = -1;
      let bestV = -1;

      for (let u = 0; u < nodes.length; u++) {
        if (!visited[u]) continue;
        for (let v = 0; v < nodes.length; v++) {
          if (visited[v]) continue;
          const d = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].y - nodes[v].y);
          if (d < bestDist) {
            bestDist = d;
            bestU = u;
            bestV = v;
          }
        }
      }

      if (bestU !== -1 && bestV !== -1) {
        visited[bestV] = true;
        mstEdges.push([nodes[bestU], nodes[bestV], bestDist]);
      }
    }

    ctx.save();
    for (const [a, b, distPx] of mstEdges) {
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.52)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      ctx.fillStyle = OCHRE;
      ctx.beginPath();
      ctx.moveTo(mx, my - 3);
      ctx.lineTo(mx + 3, my);
      ctx.lineTo(mx, my + 3);
      ctx.lineTo(mx - 3, my);
      ctx.closePath();
      ctx.fill();

      if (distPx > 70) {
        const ratio = (distPx / Math.min(vp.drawW, vp.drawH)).toFixed(2);
        ctx.font = '500 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = 'rgba(200, 162, 90, 0.85)';
        ctx.fillText(`λ=${ratio}`, mx + 6, my - 4);
      }
    }

    for (const n of nodes) {
      ctx.strokeStyle = n.kind === 'object' ? OCHRE : n.kind === 'animal' ? CELADON : IVORY;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawVectorField(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    ctx.save();
    for (const v of frame.motion.vectors) {
      const px = this.projX(v.x, vp);
      const py = this.projY(v.y, vp);
      const scale = Math.min(38, v.mag * 32);
      const angle = Math.atan2(v.vy, v.vx);
      const ex = px + Math.cos(angle) * scale;
      const ey = py + Math.sin(angle) * scale;

      const alpha = Math.min(0.7, 0.2 + v.mag * 0.42);
      ctx.strokeStyle = `rgba(217, 78, 42, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.05;

      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const head = 4;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - head * Math.cos(angle - Math.PI / 6), ey - head * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - head * Math.cos(angle + Math.PI / 6), ey - head * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGoldenSpiralOverlay(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    bounds: { x: number; y: number; w: number; h: number }
  ): void {
    const bw = bounds.w * vp.drawW * 1.1;
    const bh = bw * PHI;
    const cx = this.projX(bounds.x + bounds.w * 0.5, vp);
    const cy = this.projY(bounds.y + bounds.h * 0.5, vp);
    const rx = cx - bw * 0.5;
    const ry = cy - bh * 0.5;

    ctx.save();
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.58)';
    ctx.lineWidth = 0.85;
    ctx.strokeRect(rx, ry, bw, bh);

    let x = rx;
    let y = ry;
    let rectW = bw;
    let rectH = bh;

    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const dir = i % 4;
      if (dir === 0) {
        const s = rectW;
        ctx.strokeRect(x, y, s, s);
        ctx.arc(x + s, y + s, s, Math.PI, Math.PI * 1.5);
        y += s;
        rectH -= s;
      } else if (dir === 1) {
        const s = rectH;
        ctx.strokeRect(x + rectW - s, y, s, s);
        ctx.arc(x + rectW - s, y + s, s, Math.PI * 1.5, Math.PI * 2);
        rectW -= s;
      } else if (dir === 2) {
        const s = rectW;
        ctx.strokeRect(x, y + rectH - s, s, s);
        ctx.arc(x, y + rectH - s, s, 0, Math.PI * 0.5);
        rectH -= s;
      } else {
        const s = rectH;
        ctx.strokeRect(x, y, s, s);
        ctx.arc(x + s, y, s, Math.PI * 0.5, Math.PI);
        x += s;
        rectW -= s;
      }
      if (rectW < 4 || rectH < 4) break;
    }
    ctx.strokeStyle = OCHRE;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    this.drawMicroTag(ctx, rx, Math.max(24, ry - 6), 'HUMAN 1 · GOLDEN SPIRAL φ', OCHRE);
    ctx.restore();
  }

  private updateAndDrawTrails(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    const now = frame.timestamp;
    const maxAge = 1500;

    for (let i = 0; i < 2; i++) {
      const hand = frame.hands[i];
      if (hand) {
        const pt: Vec2 = {
          x: this.projX(hand.indexTip.x, vp),
          y: this.projY(hand.indexTip.y, vp),
        };
        this.trails[i].push({ x: pt.x, y: pt.y, bornAt: now });
      }
      this.trails[i] = this.trails[i].filter((p) => now - p.bornAt < maxAge);

      const trail = this.trails[i];
      if (trail.length < 2) continue;

      ctx.save();
      ctx.lineCap = 'round';
      for (let j = 1; j < trail.length; j++) {
        const p0 = trail[j - 1];
        const p1 = trail[j];
        const life = 1 - (now - p1.bornAt) / maxAge;
        ctx.strokeStyle =
          i === 0
            ? `rgba(217, 78, 42, ${(life * 0.85).toFixed(2)})`
            : `rgba(92, 155, 138, ${(life * 0.85).toFixed(2)})`;
        ctx.lineWidth = 0.8 + life * 2.1;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

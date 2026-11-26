import type { AppState, TelemetryFrame, Vec3, VideoViewport } from '../types';
import { renderAnatomicalBodyMesh } from './bodyMesh';
import { GeometryLayerRenderer } from './geometryLayers';
import { PlaygroundLayerRenderer } from './playgroundLayers';

const BG_OBSIDIAN = '#0C0D0E';
const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';
const HALO = 'rgba(12, 13, 14, 0.62)';

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export class CanvasRenderer {
  public readonly geometry = new GeometryLayerRenderer();
  public readonly playground = new PlaygroundLayerRenderer();

  public computeVideoViewport(
    video: HTMLVideoElement,
    w: number,
    h: number
  ): VideoViewport {
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.max(w / vw, h / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    return {
      dx: (w - drawW) * 0.5,
      dy: (h - drawH) * 0.5,
      drawW,
      drawH,
      aspect: vw / vh,
    };
  }

  public render(
    canvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    frame: TelemetryFrame,
    state: AppState
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    const vp = this.computeVideoViewport(video, w, h);

    // 1. Archival obsidian backdrop
    ctx.fillStyle = BG_OBSIDIAN;
    ctx.fillRect(0, 0, w, h);

    // 2. Mirrored camera feed with opacity
    const effectiveOpacity = state.pureGeometry ? 0 : state.cameraOpacity;
    if (effectiveOpacity > 0.005 && video.readyState >= 2 && video.videoWidth > 0) {
      ctx.save();
      ctx.globalAlpha = effectiveOpacity;
      this.drawVideoCover(ctx, video, w, vp, state.mirrorVideo);
      ctx.restore();

      const grad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        Math.min(w, h) * 0.28,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.74
      );
      grad.addColorStop(0, 'rgba(12, 13, 14, 0.06)');
      grad.addColorStop(1, 'rgba(12, 13, 14, 0.52)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 3. Precision millimeter drafting grid
    if (state.showGrid || state.pureGeometry) {
      this.drawDraftingGrid(ctx, w, h, state.pureGeometry ? 0.11 : 0.05);
    }

    // 4. Strict per-tab domain separation:
    //    01 Equations -> kinematic lines, anatomical mesh, mouth/tongue parabola, dimensional calipers
    //    02 Geometry  -> pure sacred & natural geometric patterns/shapes ONLY (no wireframe lines!)
    //    03 Playground -> pure interactive parametric & Fourier math toys ONLY
    if (state.activeTab === 'equations') {
      renderAnatomicalBodyMesh(ctx, vp, frame.pose, frame.face, 0.92);
      this.drawElbowAngleCallouts(ctx, vp, frame);
      this.drawEquationAnchors(ctx, vp, frame);
      this.drawMouthTongueEquations(ctx, vp, frame);
      this.drawEntityEquationCalipers(ctx, vp, frame);
    } else if (state.activeTab === 'geometry') {
      this.geometry.render(ctx, vp, frame, state.geometryLayers);
    } else if (state.activeTab === 'playground') {
      this.playground.render(ctx, w, h, vp, frame, state.playground);
    }

    // 5. Corner optical registration marks
    this.drawRegistrationMarks(ctx, w, h, frame);

    ctx.restore();
  }

  private drawVideoCover(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    w: number,
    vp: VideoViewport,
    mirror: boolean
  ): void {
    ctx.save();
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, vp.dx, vp.dy, vp.drawW, vp.drawH);
    ctx.restore();
  }

  private drawDraftingGrid(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    alpha: number
  ): void {
    const step = 48;
    ctx.save();
    ctx.strokeStyle = `rgba(239, 236, 228, ${alpha})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    ctx.strokeStyle = `rgba(239, 236, 228, ${(alpha * 1.6).toFixed(3)})`;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  private drawMicroPill(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    accentColor = IVORY
  ): void {
    ctx.save();
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    const tw = ctx.measureText(text).width;
    const padX = 6;
    const boxH = 16;

    ctx.fillStyle = 'rgba(12, 13, 14, 0.82)';
    ctx.fillRect(x, y - boxH + 3, tw + padX * 2, boxH);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 0.7;
    ctx.strokeRect(x, y - boxH + 3, tw + padX * 2, boxH);

    ctx.fillStyle = IVORY;
    ctx.fillText(text, x + padX, y - 1);
    ctx.restore();
  }

  private drawPrecisionJoint(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    ringColor: string
  ): void {
    ctx.save();
    ctx.fillStyle = BG_OBSIDIAN;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.2, radius * 0.34), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawAngleArc(
    ctx: CanvasRenderingContext2D,
    a: { x: number; y: number },
    b: { x: number; y: number },
    c: { x: number; y: number },
    radius: number,
    color: string
  ): void {
    const a1 = Math.atan2(a.y - b.y, a.x - b.x);
    const a2 = Math.atan2(c.y - b.y, c.x - b.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.arc(b.x, b.y, radius, a1, a1 + diff, diff < 0);
    ctx.stroke();
    ctx.restore();
  }

  private drawElbowAngleCallouts(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    if (!frame.pose.detected) return;
    const lm = frame.pose.landmarks;
    const p = (idx: number): { x: number; y: number } | null => {
      const pt: Vec3 | undefined = lm[idx];
      if (!pt || pt.x < -0.05 || pt.x > 1.05 || pt.y < -0.05 || pt.y > 1.05) return null;
      return { x: vp.dx + pt.x * vp.drawW, y: vp.dy + pt.y * vp.drawH };
    };

    const sL = p(11);
    const eL = p(13);
    const wL = p(15);
    if (sL && eL && wL && frame.pose.leftElbowAngleDeg !== null) {
      this.drawAngleArc(ctx, sL, eL, wL, 22, OCHRE);
      this.drawMicroPill(
        ctx,
        eL.x + 14,
        eL.y - 6,
        `θ_L ${frame.pose.leftElbowAngleDeg.toFixed(0)}°`,
        OCHRE
      );
    }

    const sR = p(12);
    const eR = p(14);
    const wR = p(16);
    if (sR && eR && wR && frame.pose.rightElbowAngleDeg !== null) {
      this.drawAngleArc(ctx, sR, eR, wR, 22, OCHRE);
      this.drawMicroPill(
        ctx,
        eR.x + 14,
        eR.y - 6,
        `θ_R ${frame.pose.rightElbowAngleDeg.toFixed(0)}°`,
        OCHRE
      );
    }
  }

  /**
   * Draws an accurate architectural spider-web geodesic mesh over the open mouth
   * and extended tongue using real inner-lip landmarks + radial parabolic rings.
   */
  private drawMouthTongueEquations(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    if (!frame.face.detected) return;
    const m = frame.face.mouth;
    if (!m.isMouthOpen && !m.isTongueOut) return;

    const lm = frame.face.landmarks;
    const px = (i: number) => vp.dx + lm[i].x * vp.drawW;
    const py = (i: number) => vp.dy + lm[i].y * vp.drawH;

    const innerLipIdx = [78, 191, 80, 82, 13, 312, 310, 308, 324, 317, 14, 87];
    const lipRing = innerLipIdx
      .filter((i) => !!lm[i])
      .map((i) => ({ x: px(i), y: py(i) }));
    if (lipRing.length < 8) return;

    const cLX = vp.dx + m.leftCorner.x * vp.drawW;
    const cLY = vp.dy + m.leftCorner.y * vp.drawH;
    const cRX = vp.dx + m.rightCorner.x * vp.drawW;
    const cRY = vp.dy + m.rightCorner.y * vp.drawH;
    const uY = vp.dy + m.upperLip.y * vp.drawH;
    const lY = vp.dy + m.lowerLip.y * vp.drawH;
    const cx = (cLX + cRX) * 0.5;
    const cy = (uY + lY) * 0.5;
    const mouthW = Math.max(22, Math.hypot(cRX - cLX, cRY - cLY));

    const accent = m.isTongueOut ? CARMINE : OCHRE;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    for (let i = 0; i < lipRing.length; i++) {
      const a = lipRing[i];
      const b = lipRing[(i + 1) % lipRing.length];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(cx, cy);
      ctx.lineTo(a.x, a.y);
    }

    for (let i = 0; i < lipRing.length; i++) {
      const a = lipRing[i];
      const b = lipRing[(i + 1) % lipRing.length];
      const ax = cx + (a.x - cx) * 0.52;
      const ay = cy + (a.y - cy) * 0.52;
      const bx = cx + (b.x - cx) * 0.52;
      const by = cy + (b.y - cy) * 0.52;
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
    }

    const tongueDepth = m.isTongueOut
      ? mouthW * (0.48 + m.tongueOut * 0.42)
      : mouthW * 0.22;
    const spokes = 7;
    const rings = 3;
    const tongueGrid: { x: number; y: number }[][] = [];

    for (let r = 1; r <= rings; r++) {
      const frac = r / rings;
      const ringPts: { x: number; y: number }[] = [];
      for (let s = 0; s < spokes; s++) {
        const u = (s / (spokes - 1)) * 2 - 1;
        const x = cx + u * (mouthW * 0.42 * (0.42 + frac * 0.58));
        const y = cy + tongueDepth * frac * (1 - 0.55 * u * u);
        ringPts.push({ x, y });
      }
      tongueGrid.push(ringPts);
    }

    for (let r = 0; r < rings; r++) {
      const curr = tongueGrid[r];
      for (let s = 0; s < spokes; s++) {
        if (s < spokes - 1) {
          ctx.moveTo(curr[s].x, curr[s].y);
          ctx.lineTo(curr[s + 1].x, curr[s + 1].y);
        }
        const prev = r === 0 ? { x: cx, y: cy } : tongueGrid[r - 1][s];
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr[s].x, curr[s].y);
        if (r > 0 && s < spokes - 1) {
          ctx.moveTo(tongueGrid[r - 1][s].x, tongueGrid[r - 1][s].y);
          ctx.lineTo(curr[s + 1].x, curr[s + 1].y);
        }
      }
    }

    ctx.strokeStyle = HALO;
    ctx.lineWidth = 2.1;
    ctx.stroke();

    ctx.strokeStyle = m.isTongueOut ? 'rgba(217, 78, 42, 0.85)' : 'rgba(239, 236, 228, 0.65)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.fillStyle = IVORY;
    for (const pt of lipRing) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const ring of tongueGrid) {
      for (const pt of ring) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.drawPrecisionJoint(ctx, cx, cy, 3.0, accent);

    this.drawMicroPill(
      ctx,
      cRX + 12,
      cy + 4,
      m.isTongueOut
        ? `TONGUE ${(m.tongueOut * 100).toFixed(0)}% · MAR ${m.mar.toFixed(2)}`
        : `ORAL MAR ${m.mar.toFixed(2)}`,
      accent
    );
    ctx.restore();
  }

  /**
   * Draws architectural dimensional calipers with universal taxonomic IDs
   * (OBJECT 1, OBJECT 2, ANIMAL 1, HUMAN 2) in Equations mode.
   */
  private drawEntityEquationCalipers(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    if (frame.entities.length === 0) return;

    ctx.save();
    for (const ent of frame.entities) {
      if (ent.category === 'human' && ent.index === 1 && (frame.face.detected || frame.pose.detected)) {
        continue;
      }
      const x = vp.dx + ent.box.x * vp.drawW;
      const y = vp.dy + ent.box.y * vp.drawH;
      const w = ent.box.w * vp.drawW;
      const h = ent.box.h * vp.drawH;
      const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
      const color = ent.category === 'animal' ? CELADON : OCHRE;

      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.2;
      ctx.strokeRect(x, y, w, h);

      ctx.strokeStyle = color;
      ctx.lineWidth = 0.95;
      ctx.strokeRect(x, y, w, h);

      ctx.strokeStyle = 'rgba(239, 236, 228, 0.45)';
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
      ctx.stroke();
      ctx.setLineDash([]);

      this.drawMicroPill(
        ctx,
        x,
        Math.max(24, y - 6),
        `${ent.displayName} · r=${aspect.toFixed(2)}`,
        color
      );
    }
    ctx.restore();
  }

  private drawEquationAnchors(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame
  ): void {
    if (frame.face.detected) {
      const le = {
        x: vp.dx + frame.face.leftEyeCenter.x * vp.drawW,
        y: vp.dy + frame.face.leftEyeCenter.y * vp.drawH,
      };
      const re = {
        x: vp.dx + frame.face.rightEyeCenter.x * vp.drawW,
        y: vp.dy + frame.face.rightEyeCenter.y * vp.drawH,
      };
      const eyeColor = frame.face.isBlinking ? CARMINE : IVORY;

      ctx.save();
      for (const eye of [le, re]) {
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(eye.x, eye.y, frame.face.isBlinking ? 14 : 10, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = eyeColor;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(200, 162, 90, 0.72)';
      ctx.lineWidth = 0.9;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(le.x, le.y);
      ctx.lineTo(re.x, re.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (frame.face.faceBounds) {
        const b = frame.face.faceBounds;
        const bx = vp.dx + b.x * vp.drawW;
        const by = vp.dy + b.y * vp.drawH;
        const bw = b.w * vp.drawW;
        const bh = b.h * vp.drawH;

        const corner = 12;
        ctx.strokeStyle = 'rgba(200, 162, 90, 0.62)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, by + corner); ctx.lineTo(bx, by); ctx.lineTo(bx + corner, by);
        ctx.moveTo(bx + bw - corner, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + corner);
        ctx.moveTo(bx, by + bh - corner); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + corner, by + bh);
        ctx.moveTo(bx + bw - corner, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - corner);
        ctx.stroke();

        this.drawMicroPill(
          ctx,
          bx,
          Math.max(24, by - 8),
          `HUMAN 1 · EAR ${frame.face.earAvg.toFixed(3)} · B:${frame.face.blinkCount}`,
          eyeColor
        );
      }
      ctx.restore();
    }

    this.drawRefinedHandSkeleton(ctx, vp, frame, 0.92);
    for (const hand of frame.hands) {
      const tx = vp.dx + hand.thumbTip.x * vp.drawW;
      const ty = vp.dy + hand.thumbTip.y * vp.drawH;
      const ix = vp.dx + hand.indexTip.x * vp.drawW;
      const iy = vp.dy + hand.indexTip.y * vp.drawH;

      ctx.save();
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(ix, iy);
      ctx.stroke();

      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      const mx = (tx + ix) * 0.5;
      const my = (ty + iy) * 0.5;
      this.drawMicroPill(ctx, mx + 10, my - 4, `d=${hand.pinchDistance.toFixed(3)}`, CARMINE);

      const m5 = hand.landmarks[5];
      const m6 = hand.landmarks[6];
      const m7 = hand.landmarks[7];
      if (m5 && m6 && m7) {
        const p5 = { x: vp.dx + m5.x * vp.drawW, y: vp.dy + m5.y * vp.drawH };
        const p6 = { x: vp.dx + m6.x * vp.drawW, y: vp.dy + m6.y * vp.drawH };
        const p7 = { x: vp.dx + m7.x * vp.drawW, y: vp.dy + m7.y * vp.drawH };
        this.drawAngleArc(ctx, p5, p6, p7, 13, CELADON);
      }
      ctx.restore();
    }
  }

  private drawRefinedHandSkeleton(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    frame: TelemetryFrame,
    alpha: number
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const hand of frame.hands) {
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = hand.landmarks[a];
        const pb = hand.landmarks[b];
        if (!pa || !pb) continue;
        ctx.moveTo(vp.dx + pa.x * vp.drawW, vp.dy + pa.y * vp.drawH);
        ctx.lineTo(vp.dx + pb.x * vp.drawW, vp.dy + pb.y * vp.drawH);
      }

      ctx.strokeStyle = `rgba(12, 13, 14, ${(alpha * 0.6).toFixed(2)})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.strokeStyle = `rgba(92, 155, 138, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      const tips = new Set([0, 4, 8, 12, 16, 20]);
      for (let i = 0; i < hand.landmarks.length; i++) {
        const p = hand.landmarks[i];
        const px = vp.dx + p.x * vp.drawW;
        const py = vp.dy + p.y * vp.drawH;
        const r = tips.has(i) ? 3.8 : 2.3;
        this.drawPrecisionJoint(ctx, px, py, r, tips.has(i) ? IVORY : CELADON);
      }
    }
    ctx.restore();
  }

  private drawRegistrationMarks(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame
  ): void {
    const m = 18;
    const len = 14;
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
    ctx.moveTo(w - m - len, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + len);
    ctx.moveTo(m, h - m - len); ctx.lineTo(m, h - m); ctx.lineTo(m + len, h - m);
    ctx.moveTo(w - m - len, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - len);
    ctx.stroke();

    ctx.fillStyle = 'rgba(239, 236, 228, 0.55)';
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText(
      `OPTICAL FIELD · ${frame.fps.toFixed(0)} FPS · H:${frame.counts.humans} O:${frame.counts.objects} A:${frame.counts.animals}`,
      m + 18,
      m + 11
    );

    if (frame.face.mouth.isTongueOut) {
      ctx.fillStyle = CARMINE;
      ctx.fillText('● TONGUE DETECTED', w - m - 132, m + 11);
    } else if (frame.face.isBlinking) {
      ctx.fillStyle = CARMINE;
      ctx.fillText('● BLINK EVENT', w - m - 102, m + 11);
    }
    ctx.restore();
  }
}

import type { AppState, TelemetryFrame } from '../types';
import { GeometryLayerRenderer } from './geometryLayers';
import { PlaygroundLayerRenderer } from './playgroundLayers';

const BG_OBSIDIAN = '#0C0D0E';
const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';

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

    // 1. Archival obsidian backdrop
    ctx.fillStyle = BG_OBSIDIAN;
    ctx.fillRect(0, 0, w, h);

    // 2. Mirrored camera feed with opacity (hidden when Pure Geometry blackout is active)
    const effectiveOpacity = state.pureGeometry ? 0 : state.cameraOpacity;
    if (effectiveOpacity > 0.005 && video.readyState >= 2 && video.videoWidth > 0) {
      ctx.save();
      ctx.globalAlpha = effectiveOpacity;
      this.drawVideoCover(ctx, video, w, h, state.mirrorVideo);
      ctx.restore();

      // Subtle archival matte vignette for legibility of hairline math
      const grad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        Math.min(w, h) * 0.25,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.72
      );
      grad.addColorStop(0, 'rgba(12, 13, 14, 0.08)');
      grad.addColorStop(1, 'rgba(12, 13, 14, 0.56)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 3. Precision millimeter drafting grid (stronger in Pure Geometry mode)
    if (state.showGrid || state.pureGeometry) {
      this.drawDraftingGrid(ctx, w, h, state.pureGeometry ? 0.11 : 0.055);
    }

    // 4. Tab-specific mathematical & geometric overlays
    if (state.activeTab === 'equations') {
      this.drawEquationAnchors(ctx, w, h, frame);
    } else if (state.activeTab === 'geometry') {
      this.geometry.render(ctx, w, h, frame, state.geometryLayers);
      this.drawHandSkeleton(ctx, w, h, frame, 0.45);
    } else if (state.activeTab === 'playground') {
      this.drawHandSkeleton(ctx, w, h, frame, 0.4);
      this.playground.render(ctx, w, h, frame, state.playground);
    }

    // 5. Corner optical registration marks (crop marks / instrument reticle)
    this.drawRegistrationMarks(ctx, w, h, frame);

    ctx.restore();
  }

  private drawVideoCover(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    w: number,
    h: number,
    mirror: boolean
  ): void {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const scale = Math.max(w / vw, h / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const dx = (w - drawW) * 0.5;
    const dy = (h - drawH) * 0.5;

    ctx.save();
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, dx, dy, drawW, drawH);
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

    // Subtle center axes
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

  private drawEquationAnchors(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame
  ): void {
    // Face ocular reticle + EAR callout + Euler axis triad
    if (frame.face.detected) {
      const le = { x: frame.face.leftEyeCenter.x * w, y: frame.face.leftEyeCenter.y * h };
      const re = { x: frame.face.rightEyeCenter.x * w, y: frame.face.rightEyeCenter.y * h };
      const eyeColor = frame.face.isBlinking ? CARMINE : IVORY;

      ctx.save();
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = 1.1;

      for (const eye of [le, re]) {
        ctx.beginPath();
        ctx.arc(eye.x, eye.y, frame.face.isBlinking ? 14 : 10, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Inter-ocular baseline
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.65)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(le.x, le.y);
      ctx.lineTo(re.x, re.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Leader line to EAR readout
      const midX = (le.x + re.x) * 0.5;
      const midY = (le.y + re.y) * 0.5;
      ctx.strokeStyle = 'rgba(239, 236, 228, 0.45)';
      ctx.beginPath();
      ctx.moveTo(midX, midY - 12);
      ctx.lineTo(midX + 24, midY - 42);
      ctx.lineTo(midX + 128, midY - 42);
      ctx.stroke();

      ctx.fillStyle = eyeColor;
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillText(
        `EAR ${frame.face.earAvg.toFixed(3)} · B:${frame.face.blinkCount}`,
        midX + 28,
        midY - 47
      );

      // Face proportion frame
      if (frame.face.faceBounds) {
        const b = frame.face.faceBounds;
        const bx = b.x * w;
        const by = b.y * h;
        const bw = b.w * w;
        const bh = b.h * h;
        const corner = 12;
        ctx.strokeStyle = 'rgba(200, 162, 90, 0.55)';
        ctx.lineWidth = 1;
        // Corner brackets only (no heavy full box)
        ctx.beginPath();
        ctx.moveTo(bx, by + corner); ctx.lineTo(bx, by); ctx.lineTo(bx + corner, by);
        ctx.moveTo(bx + bw - corner, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + corner);
        ctx.moveTo(bx, by + bh - corner); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + corner, by + bh);
        ctx.moveTo(bx + bw - corner, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - corner);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hand skeleton + live pinch caliper + knuckle angle arc
    this.drawHandSkeleton(ctx, w, h, frame, 0.85);
    for (const hand of frame.hands) {
      const tx = hand.thumbTip.x * w;
      const ty = hand.thumbTip.y * h;
      const ix = hand.indexTip.x * w;
      const iy = hand.indexTip.y * h;

      ctx.save();
      // Pinch caliper line
      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(ix, iy);
      ctx.stroke();

      const mx = (tx + ix) * 0.5;
      const my = (ty + iy) * 0.5;
      ctx.fillStyle = IVORY;
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillText(`d=${hand.pinchDistance.toFixed(3)}`, mx + 8, my - 6);

      // Knuckle angle callout
      const k = hand.landmarks[6];
      if (k) {
        ctx.fillStyle = CELADON;
        ctx.fillText(`θ=${hand.indexJointAngleDeg.toFixed(0)}°`, k.x * w + 10, k.y * h - 8);
      }
      ctx.restore();
    }
  }

  private drawHandSkeleton(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame,
    alpha: number
  ): void {
    ctx.save();
    for (const hand of frame.hands) {
      ctx.strokeStyle = `rgba(92, 155, 138, ${alpha})`;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = hand.landmarks[a];
        const pb = hand.landmarks[b];
        if (!pa || !pb) continue;
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
      }
      ctx.stroke();

      ctx.fillStyle = `rgba(239, 236, 228, ${alpha})`;
      for (const p of hand.landmarks) {
        ctx.fillRect(p.x * w - 2, p.y * h - 2, 4, 4);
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
    // Top-left
    ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
    // Top-right
    ctx.moveTo(w - m - len, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + len);
    // Bottom-left
    ctx.moveTo(m, h - m - len); ctx.lineTo(m, h - m); ctx.lineTo(m + len, h - m);
    // Bottom-right
    ctx.moveTo(w - m - len, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - len);
    ctx.stroke();

    // Subtle live sensor coordinate stamp
    ctx.fillStyle = 'rgba(239, 236, 228, 0.45)';
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText(
      `OPTICAL FIELD · ${frame.fps.toFixed(0)} FPS · E_k ${frame.motion.kineticEnergy.toFixed(1)}`,
      m + 18,
      m + 11
    );

    if (frame.face.isBlinking) {
      ctx.fillStyle = CARMINE;
      ctx.fillText('● BLINK EVENT', w - m - 102, m + 11);
    } else if (frame.hands.length > 0) {
      ctx.fillStyle = OCHRE;
      ctx.fillText(`● ${frame.hands.length} HAND VECTOR${frame.hands.length > 1 ? 'S' : ''}`, w - m - 122, m + 11);
    }
    ctx.restore();
  }
}

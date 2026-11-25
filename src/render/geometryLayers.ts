import { Delaunay } from 'd3-delaunay';
import type { GeometryLayerOptions, TelemetryFrame, Vec2 } from '../types';
import { PHI } from '../math/metrics';

// Architectural palette tokens
const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';

// Subset of structural face landmarks (jaw, brow, nose bridge, cheekbones, eyes, lips)
// Keeps Delaunay/Voronoi clean and architectural rather than noisy
const STRUCTURAL_FACE_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127,
  162, 21, 54, 103, 67, 109, 33, 133, 159, 145, 362, 263, 386, 374, 1, 4, 6,
  168, 197, 195, 5, 61, 291, 13, 14, 70, 105, 107, 336, 296, 300,
];

interface TrailPoint {
  x: number;
  y: number;
  bornAt: number;
}

export class GeometryLayerRenderer {
  private trails: TrailPoint[][] = [[], []];

  public render(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame,
    options: GeometryLayerOptions
  ): void {
    if (options.vectorField) {
      this.drawVectorField(ctx, w, h, frame);
    }

    const samplePoints: [number, number][] = [];
    if (frame.face.detected) {
      for (const idx of STRUCTURAL_FACE_INDICES) {
        const p = frame.face.landmarks[idx];
        if (p) samplePoints.push([p.x * w, p.y * h]);
      }
    }
    for (const hand of frame.hands) {
      for (const p of hand.landmarks) {
        samplePoints.push([p.x * w, p.y * h]);
      }
    }

    if (samplePoints.length >= 4 && (options.delaunay || options.voronoi)) {
      const delaunay = Delaunay.from(samplePoints);

      if (options.voronoi) {
        const voronoi = delaunay.voronoi([0, 0, w, h]);
        ctx.save();
        ctx.beginPath();
        voronoi.render(ctx);
        ctx.strokeStyle = 'rgba(92, 155, 138, 0.36)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
        ctx.restore();
      }

      if (options.delaunay) {
        ctx.save();
        ctx.beginPath();
        delaunay.render(ctx);
        ctx.strokeStyle = 'rgba(239, 236, 228, 0.34)';
        ctx.lineWidth = 0.75;
        ctx.stroke();

        // Crisp vertex nodes
        ctx.fillStyle = IVORY;
        for (const [px, py] of samplePoints) {
          ctx.fillRect(px - 1.25, py - 1.25, 2.5, 2.5);
        }
        ctx.restore();
      }
    }

    if (options.goldenSpiral && frame.face.detected && frame.face.faceBounds) {
      this.drawGoldenSpiralOverlay(ctx, w, h, frame.face.faceBounds);
    }

    if (options.handTrails) {
      this.updateAndDrawTrails(ctx, w, h, frame);
    }
  }

  private drawVectorField(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame
  ): void {
    ctx.save();
    for (const v of frame.motion.vectors) {
      const px = v.x * w;
      const py = v.y * h;
      const scale = Math.min(42, v.mag * 36);
      const angle = Math.atan2(v.vy, v.vx);
      const ex = px + Math.cos(angle) * scale;
      const ey = py + Math.sin(angle) * scale;

      const alpha = Math.min(0.75, 0.22 + v.mag * 0.45);
      ctx.strokeStyle = `rgba(217, 78, 42, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.1;

      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Minimal drafting arrowhead
      const head = 4.5;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(
        ex - head * Math.cos(angle - Math.PI / 6),
        ey - head * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(ex, ey);
      ctx.lineTo(
        ex - head * Math.cos(angle + Math.PI / 6),
        ey - head * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGoldenSpiralOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    bounds: { x: number; y: number; w: number; h: number }
  ): void {
    const bw = bounds.w * w * 1.12;
    const bh = bw * PHI;
    const cx = (bounds.x + bounds.w * 0.5) * w;
    const cy = (bounds.y + bounds.h * 0.5) * h;
    const rx = cx - bw * 0.5;
    const ry = cy - bh * 0.5;

    ctx.save();
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.72)';
    ctx.lineWidth = 1;

    // Outer Golden Rectangle
    ctx.strokeRect(rx, ry, bw, bh);

    // Recursive golden subdivisions + quarter-circle Fibonacci spiral
    let x = rx;
    let y = ry;
    let rectW = bw;
    let rectH = bh;

    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const dir = i % 4;
      if (dir === 0) {
        // Square at top
        const s = rectW;
        ctx.strokeRect(x, y, s, s);
        ctx.arc(x + s, y + s, s, Math.PI, Math.PI * 1.5);
        y += s;
        rectH -= s;
      } else if (dir === 1) {
        // Square at right
        const s = rectH;
        ctx.strokeRect(x + rectW - s, y, s, s);
        ctx.arc(x + rectW - s, y + s, s, Math.PI * 1.5, Math.PI * 2);
        rectW -= s;
      } else if (dir === 2) {
        // Square at bottom
        const s = rectW;
        ctx.strokeRect(x, y + rectH - s, s, s);
        ctx.arc(x, y + rectH - s, s, 0, Math.PI * 0.5);
        rectH -= s;
      } else {
        // Square at left
        const s = rectH;
        ctx.strokeRect(x, y, s, s);
        ctx.arc(x + s, y, s, Math.PI * 0.5, Math.PI);
        x += s;
        rectW -= s;
      }
      if (rectW < 4 || rectH < 4) break;
    }
    ctx.strokeStyle = OCHRE;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Label
    ctx.fillStyle = OCHRE;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText('φ = 1.61803…', rx + 4, ry - 6);
    ctx.restore();
  }

  private updateAndDrawTrails(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame
  ): void {
    const now = frame.timestamp;
    const maxAge = 1600;

    for (let i = 0; i < 2; i++) {
      const hand = frame.hands[i];
      if (hand) {
        const pt: Vec2 = { x: hand.indexTip.x * w, y: hand.indexTip.y * h };
        this.trails[i].push({ x: pt.x, y: pt.y, bornAt: now });
      }
      this.trails[i] = this.trails[i].filter((p) => now - p.bornAt < maxAge);

      const trail = this.trails[i];
      if (trail.length < 2) continue;

      ctx.save();
      for (let j = 1; j < trail.length; j++) {
        const p0 = trail[j - 1];
        const p1 = trail[j];
        const life = 1 - (now - p1.bornAt) / maxAge;
        ctx.strokeStyle =
          i === 0
            ? `rgba(217, 78, 42, ${(life * 0.85).toFixed(2)})`
            : `rgba(92, 155, 138, ${(life * 0.85).toFixed(2)})`;
        ctx.lineWidth = 0.8 + life * 2.2;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Also draw live hand velocity vector from palm
    for (const hand of frame.hands) {
      const px = hand.palmCenter.x * w;
      const py = hand.palmCenter.y * h;
      ctx.save();
      ctx.strokeStyle = CELADON;
      ctx.fillStyle = CARMINE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 5 + Math.min(28, hand.velocity * 14), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

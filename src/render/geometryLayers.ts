import { Delaunay } from 'd3-delaunay';
import type {
  DetectedSceneObject,
  GeometryLayerOptions,
  TelemetryFrame,
  Vec2,
  VideoViewport,
} from '../types';
import { PHI } from '../math/metrics';

const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';
const OBSIDIAN_HALO = 'rgba(12, 13, 14, 0.58)';

const STRUCTURAL_FACE_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127,
  162, 21, 54, 103, 67, 109, 33, 133, 159, 145, 362, 263, 386, 374, 1, 4, 6,
  168, 197, 195, 5, 61, 291, 13, 14, 70, 105, 107, 336, 296, 300,
];

const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5)); // ~137.5077°

interface TrailPoint {
  x: number;
  y: number;
  bornAt: number;
}

interface ConstellationNode {
  x: number;
  y: number;
  kind: 'face' | 'hand' | 'object';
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

    // 1. Distinct sacred/natural geometric patterns for EACH detected surrounding object
    if (options.objectPatterns && frame.objects.length > 0) {
      for (const obj of frame.objects) {
        this.drawObjectPattern(ctx, vp, obj, tSec);
      }
    }

    // 2. Clean local Delaunay triangulation (computed separately per face and per hand
    //    so zero messy lines bridge across empty background air!)
    if (options.delaunay) {
      if (frame.face.detected) {
        const facePts: [number, number][] = [];
        for (const idx of STRUCTURAL_FACE_INDICES) {
          const p = frame.face.landmarks[idx];
          if (p) facePts.push([this.projX(p.x, vp), this.projY(p.y, vp)]);
        }
        this.drawPrunedDelaunay(ctx, facePts, vp.drawW * 0.14, 'rgba(239, 236, 228, 0.36)');
      }

      for (const hand of frame.hands) {
        const handPts: [number, number][] = hand.landmarks.map((p) => [
          this.projX(p.x, vp),
          this.projY(p.y, vp),
        ]);
        this.drawPrunedDelaunay(ctx, handPts, vp.drawW * 0.14, 'rgba(92, 155, 138, 0.44)');
      }
    }

    // 3. Golden Ratio & Fibonacci Spiral anchored to face
    if (options.goldenSpiral && frame.face.detected && frame.face.faceBounds) {
      this.drawGoldenSpiralOverlay(ctx, vp, frame.face.faceBounds);
    }

    // 4. Clean Harmonic Minimum Spanning Tree (MST) connecting all active entities
    if (options.constellation) {
      this.drawHarmonicConstellation(ctx, vp, frame);
    }

    // 5. Decaying hand trajectory splines
    if (options.handTrails) {
      this.updateAndDrawTrails(ctx, vp, frame);
    }
  }

  /**
   * Renders Delaunay triangulation with edge-length pruning so no long, messy
   * stray edges cut across empty air.
   */
  private drawPrunedDelaunay(
    ctx: CanvasRenderingContext2D,
    pts: [number, number][],
    maxEdgePx: number,
    strokeColor: string
  ): void {
    if (pts.length < 3) return;
    const delaunay = Delaunay.from(pts);
    const { triangles } = delaunay;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < triangles.length; i += 3) {
      const a = pts[triangles[i]];
      const b = pts[triangles[i + 1]];
      const c = pts[triangles[i + 2]];
      const dAB = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const dBC = Math.hypot(b[0] - c[0], b[1] - c[1]);
      const dCA = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (dAB <= maxEdgePx) {
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      if (dBC <= maxEdgePx) {
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
      }
      if (dCA <= maxEdgePx) {
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(a[0], a[1]);
      }
    }

    // Soft dark halo for contrast, then crisp architectural hairline
    ctx.strokeStyle = OBSIDIAN_HALO;
    ctx.lineWidth = 1.9;
    ctx.stroke();

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Refined micro-nodes
    ctx.fillStyle = IVORY;
    for (const [px, py] of pts) {
      ctx.beginPath();
      ctx.arc(px, py, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Renders a distinct natural/sacred geometric pattern tailored to each detected object.
   */
  private drawObjectPattern(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    obj: DetectedSceneObject,
    tSec: number
  ): void {
    const x = this.projX(obj.box.x, vp);
    const y = this.projY(obj.box.y, vp);
    const w = obj.box.w * vp.drawW;
    const h = obj.box.h * vp.drawH;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.46;

    ctx.save();

    // Subtle corner registration brackets around the object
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

    if (obj.pattern === 'golden-grid') {
      patternTag = 'GOLDEN ARMATURE φ';
      this.drawGoldenArmature(ctx, x, y, w, h);
    } else if (obj.pattern === 'phyllotaxis') {
      patternTag = 'PHYLLOTAXIS 137.5°';
      this.drawPhyllotaxis(ctx, cx, cy, r, tSec);
    } else if (obj.pattern === 'vesica') {
      patternTag = 'SEED OF LIFE';
      this.drawSeedOfLife(ctx, cx, cy, r, tSec);
    } else if (obj.pattern === 'honeycomb') {
      patternTag = 'HEX LATTICE';
      this.drawHoneycomb(ctx, x, y, w, h);
    } else {
      patternTag = 'PLATONIC OCTAHEDRON';
      this.drawPlatonicWireframe(ctx, cx, cy, r, tSec);
    }

    // Crisp archival micro-pill label
    const tagText = `${obj.label.toUpperCase()} · ${patternTag}`;
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    const textW = ctx.measureText(tagText).width;
    const pillX = x;
    const pillY = Math.max(24, y - 19);

    ctx.fillStyle = 'rgba(12, 13, 14, 0.78)';
    ctx.fillRect(pillX, pillY, textW + 12, 16);
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.55)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(pillX, pillY, textW + 12, 16);

    ctx.fillStyle = IVORY;
    ctx.fillText(tagText, pillX + 6, pillY + 11);

    ctx.restore();
  }

  private drawGoldenArmature(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const phiInv = 1 / PHI; // 0.618
    const gx1 = x + w * (1 - phiInv);
    const gx2 = x + w * phiInv;
    const gy1 = y + h * (1 - phiInv);
    const gy2 = y + h * phiInv;

    ctx.save();
    ctx.strokeStyle = 'rgba(200, 162, 90, 0.68)';
    ctx.lineWidth = 0.9;

    // Harmonic diagonals & golden grid lines
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + w, y + h);
    ctx.moveTo(x + w, y); ctx.lineTo(x, y + h);
    ctx.moveTo(gx1, y); ctx.lineTo(gx1, y + h);
    ctx.moveTo(gx2, y); ctx.lineTo(gx2, y + h);
    ctx.moveTo(x, gy1); ctx.lineTo(x + w, gy1);
    ctx.moveTo(x, gy2); ctx.lineTo(x + w, gy2);
    ctx.stroke();

    // Inner golden core diamond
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
    // Outer containing harmonic circle
    ctx.strokeStyle = 'rgba(92, 155, 138, 0.45)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Golden-angle Vogel spiral seeds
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

    // Outer circle + center circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, subR, 0, Math.PI * 2);
    ctx.stroke();

    // 6-fold petals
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
    h: number
  ): void {
    const hexR = Math.max(12, Math.min(24, Math.min(w, h) * 0.14));
    const dx = hexR * 1.5;
    const dy = hexR * Math.sqrt(3);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4));
    ctx.clip();

    ctx.strokeStyle = 'rgba(92, 155, 138, 0.55)';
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
    // 3D Octahedron vertices rotated smoothly in SO(3)
    const verts: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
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

  /**
   * Connects all active geometric entities (face, hands, detected room objects)
   * using Prim's Minimum Spanning Tree so everything forms one unified,
   * non-overlapping harmonic web with zero messy crossing lines.
   */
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
        kind: 'face',
      });
    }

    for (const hand of frame.hands) {
      nodes.push({
        x: this.projX(hand.palmCenter.x, vp),
        y: this.projY(hand.palmCenter.y, vp),
        kind: 'hand',
      });
    }

    for (const obj of frame.objects) {
      nodes.push({
        x: this.projX(obj.box.x + obj.box.w * 0.5, vp),
        y: this.projY(obj.box.y + obj.box.h * 0.5, vp),
        kind: 'object',
      });
    }

    if (nodes.length < 2) return;

    // Prim's Minimum Spanning Tree (N - 1 cleanest edges)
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
      // Subtle dashed ochre geodesic chord
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.52)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Tiny midpoint diamond + golden ratio tick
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

      // Subtle normalized harmonic distance annotation
      if (distPx > 70) {
        const ratio = (distPx / Math.min(vp.drawW, vp.drawH)).toFixed(2);
        ctx.font = '500 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = 'rgba(200, 162, 90, 0.85)';
        ctx.fillText(`λ=${ratio}`, mx + 6, my - 4);
      }
    }

    // Concentric anchor rings on constellation hubs
    for (const n of nodes) {
      ctx.strokeStyle = n.kind === 'object' ? OCHRE : IVORY;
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

    ctx.fillStyle = OCHRE;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText('φ = 1.61803…', rx + 4, ry - 6);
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

import type { AppState, TelemetryFrame, Vec2 } from '../types';
import type { EpicycleTerm } from '../math/fourier';

const WALL = '#F3F3F1';
const INK = '#111111';
const MUTED = '#737370';
const RULE = 'rgba(17, 17, 17, 0.13)';
const RULE_STRONG = 'rgba(17, 17, 17, 0.28)';
const SIGNAL = '#D4381A';

export interface LiveSketchTelemetry {
  drawnStrokes: { points: Vec2[]; color: string }[];
  activeStroke: Vec2[];
  activeSolvedIdx: number;
  activeTerms: EpicycleTerm[];
  activePhaseAngle: number;
  isPlaying: boolean;
}

/**
 * Pure Swiss-gallery 60 FPS live mathematical figures for the sidebar:
 * 1. Equations -> Live 6-point Ocular Aperture Polygon + rolling EAR(t) oscilloscope.
 * 2. Playground (Lissajous) -> Live orthogonal sin(at+δ) & sin(bt) harmonic phase-space generator.
 * 3. Playground (Rhodonea Rose) -> Live polar r(θ)=cos(n/d·θ) sweep + Cartesian zero-crossing wave.
 * 4. Playground (Single Stroke) -> Live complex-plane phasor sum + discrete |X_k| stem spectrum.
 * 5. Playground (Multi Stroke) -> Live unit-square multi-stroke blueprint + 2×3 rotating harmonic phasor wheels.
 */
export class SidebarMathVisuals {
  public readonly earCanvas: HTMLCanvasElement;
  public readonly geometryCanvas: HTMLCanvasElement;
  public readonly playgroundCanvas: HTMLCanvasElement;

  private readonly earCtx: CanvasRenderingContext2D;
  private readonly geoCtx: CanvasRenderingContext2D;
  private readonly pgCtx: CanvasRenderingContext2D;

  private earHistory: { ear: number; blink: boolean }[] = [];
  private readonly maxEarSamples = 96;
  private lastEarPushMs = 0;

  constructor() {
    this.earCanvas = document.createElement('canvas');
    this.earCanvas.className = 'sidebar-math-canvas sidebar-math-canvas--ear';
    this.geometryCanvas = document.createElement('canvas');
    this.geometryCanvas.className = 'sidebar-math-canvas sidebar-math-canvas--geo';
    this.playgroundCanvas = document.createElement('canvas');
    this.playgroundCanvas.className = 'sidebar-math-canvas sidebar-math-canvas--pg';

    const eCtx = this.earCanvas.getContext('2d');
    const gCtx = this.geometryCanvas.getContext('2d');
    const pCtx = this.playgroundCanvas.getContext('2d');
    if (!eCtx || !gCtx || !pCtx) throw new Error('Unable to initialize sidebar math canvases');
    this.earCtx = eCtx;
    this.geoCtx = gCtx;
    this.pgCtx = pCtx;
  }

  private prepareCanvas(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    fallbackW: number,
    fallbackH: number
  ): { w: number; h: number } {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width || fallbackW));
    const h = Math.max(48, Math.round(rect.height || fallbackH));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { w, h };
  }

  public render(
    frame: TelemetryFrame,
    state: AppState,
    lissajous: { a: number; b: number; delta: number },
    rose: { n: number; d: number },
    sketch: LiveSketchTelemetry
  ): void {
    // Continuously sample EAR(t) at ~30 Hz whenever face is tracked
    if (frame.timestamp - this.lastEarPushMs >= 32) {
      this.lastEarPushMs = frame.timestamp;
      this.earHistory.push({
        ear: frame.face.detected ? frame.face.earAvg : 0.28,
        blink: frame.face.isBlinking,
      });
      if (this.earHistory.length > this.maxEarSamples) {
        this.earHistory.shift();
      }
    }

    if (state.activeTab === 'equations' && this.earCanvas.isConnected) {
      this.drawOcularApertureAndScope(frame);
    } else if (state.activeTab === 'geometry' && this.geometryCanvas.isConnected) {
      this.drawPhyllotaxisParastichySpecimen(frame);
    } else if (state.activeTab === 'playground' && this.playgroundCanvas.isConnected) {
      if (state.playground.sketchMode === 'single') {
        this.drawSingleStrokeSpectrum(frame.timestamp, sketch);
      } else if (state.playground.sketchMode === 'multi') {
        this.drawMultiStrokePhaseMatrix(frame.timestamp, sketch);
      } else if (state.playground.mode === 'rose') {
        this.drawRhodoneaPolarScope(frame.timestamp, rose);
      } else {
        this.drawLissajousHarmonicGenerator(frame.timestamp, lissajous);
      }
    }
  }

  /**
   * Equations Tab: Live 6-point Ocular Aperture Geometry (p1..p6) + rolling EAR(t) oscilloscope.
   */
  private drawOcularApertureAndScope(frame: TelemetryFrame): void {
    const ctx = this.earCtx;
    const { w, h } = this.prepareCanvas(this.earCanvas, ctx, 380, 68);
    const ear = frame.face.detected ? frame.face.earAvg : 0.28;
    const isBlink = frame.face.isBlinking;

    ctx.fillStyle = WALL;
    ctx.fillRect(0, 0, w, h);

    // ── Left: Exact 6-Point Parametric Eye Polygon (p1..p6) ──────────────────
    const eyeBoxW = 86;
    const cx = eyeBoxW * 0.5;
    const cy = h * 0.5;
    const halfW = 30;
    const halfH = Math.max(1.5, Math.min(20, (ear / 0.38) * 18));

    const p1 = { x: cx - halfW, y: cy };
    const p4 = { x: cx + halfW, y: cy };
    const p2 = { x: cx - halfW * 0.36, y: cy - halfH };
    const p3 = { x: cx + halfW * 0.36, y: cy - halfH };
    const p5 = { x: cx + halfW * 0.36, y: cy + halfH };
    const p6 = { x: cx - halfW * 0.36, y: cy + halfH };

    // Horizontal axis ||p1 - p4||
    ctx.strokeStyle = RULE_STRONG;
    ctx.lineWidth = 0.85;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical aperture chords ||p2 - p6|| and ||p3 - p5||
    ctx.strokeStyle = isBlink ? SIGNAL : 'rgba(17, 17, 17, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(p2.x, p2.y);
    ctx.lineTo(p6.x, p6.y);
    ctx.moveTo(p3.x, p3.y);
    ctx.lineTo(p5.x, p5.y);
    ctx.stroke();

    // 6-point hexagonal eye contour
    ctx.strokeStyle = isBlink ? SIGNAL : INK;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.lineTo(p5.x, p5.y);
    ctx.lineTo(p6.x, p6.y);
    ctx.closePath();
    ctx.stroke();

    // Exact 6 landmark vertices
    ctx.fillStyle = isBlink ? SIGNAL : INK;
    for (const pt of [p1, p2, p3, p4, p5, p6]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Divider rule between aperture & oscilloscope
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(eyeBoxW, 6);
    ctx.lineTo(eyeBoxW, h - 6);
    ctx.stroke();

    // ── Right: Rolling EAR(t) Real-Time Oscilloscope ─────────────────────────
    const sx = eyeBoxW + 12;
    const sw = w - sx - 4;
    const topY = 8;
    const botY = h - 10;
    const earMin = 0.06;
    const earMax = 0.40;
    const mapY = (val: number) => {
      const n = Math.max(0, Math.min(1, (val - earMin) / (earMax - earMin)));
      return botY - n * (botY - topY);
    };

    // Subtle horizontal reference ticks (0.35, 0.19 threshold)
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(sx, topY);
    ctx.lineTo(sx + sw, topY);
    ctx.moveTo(sx, botY);
    ctx.lineTo(sx + sw, botY);
    ctx.stroke();

    const threshY = mapY(0.19);
    ctx.strokeStyle = 'rgba(212, 56, 26, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, threshY);
    ctx.lineTo(sx + sw, threshY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '400 8.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = SIGNAL;
    ctx.textAlign = 'right';
    ctx.fillText('0.19', sx + sw, threshY - 3);

    // Live EAR(t) trace
    if (this.earHistory.length > 1) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const denom = Math.max(1, this.maxEarSamples - 1);
      const offset = this.maxEarSamples - this.earHistory.length;
      for (let i = 0; i < this.earHistory.length; i++) {
        const px = sx + ((i + offset) / denom) * sw;
        const py = mapY(this.earHistory[i].ear);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Mark blink events in vermilion & draw live leading point
      for (let i = 0; i < this.earHistory.length; i++) {
        if (this.earHistory[i].blink) {
          const px = sx + ((i + offset) / denom) * sw;
          const py = mapY(this.earHistory[i].ear);
          ctx.fillStyle = SIGNAL;
          ctx.beginPath();
          ctx.arc(px, py, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const last = this.earHistory[this.earHistory.length - 1];
      const lx = sx + sw;
      const ly = mapY(last.ear);
      ctx.fillStyle = last.blink ? SIGNAL : INK;
      ctx.beginPath();
      ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Exact precomputed 3D Golden Icosahedron & Dual Dodecahedron geometry (100% Euclidean exact)
  private readonly icoVerts: [number, number, number][] = (() => {
    const phi = (1 + Math.sqrt(5)) / 2;
    const raw: [number, number, number][] = [
      [0, 1, phi], [0, -1, phi], [0, 1, -phi], [0, -1, -phi],
      [1, phi, 0], [-1, phi, 0], [1, -phi, 0], [-1, -phi, 0],
      [phi, 0, 1], [-phi, 0, 1], [phi, 0, -1], [-phi, 0, -1],
    ];
    const inv = 1 / Math.hypot(1, phi);
    return raw.map(([x, y, z]) => [x * inv, y * inv, z * inv]);
  })();

  private readonly icoEdges: [number, number][] = (() => {
    const edges: [number, number][] = [];
    const phi = (1 + Math.sqrt(5)) / 2;
    const edgeLen = 2 / Math.hypot(1, phi);
    for (let i = 0; i < this.icoVerts.length; i++) {
      for (let j = i + 1; j < this.icoVerts.length; j++) {
        const a = this.icoVerts[i];
        const b = this.icoVerts[j];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        if (Math.abs(d - edgeLen) < 0.05) edges.push([i, j]);
      }
    }
    return edges;
  })();

  private readonly dualDodeca: {
    verts: [number, number, number][];
    edges: [number, number][];
  } = (() => {
    // 20 exact faces of the icosahedron -> 20 exact dual dodecahedron vertices
    const edgeSet = new Set(this.icoEdges.map(([a, b]) => `${a}-${b}`));
    const hasEdge = (u: number, v: number) =>
      edgeSet.has(u < v ? `${u}-${v}` : `${v}-${u}`);

    const faces: [number, number, number][] = [];
    const verts: [number, number, number][] = [];
    const n = this.icoVerts.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (!hasEdge(i, j)) continue;
        for (let k = j + 1; k < n; k++) {
          if (hasEdge(i, k) && hasEdge(j, k)) {
            faces.push([i, j, k]);
            const a = this.icoVerts[i];
            const b = this.icoVerts[j];
            const c = this.icoVerts[k];
            const mx = (a[0] + b[0] + c[0]) / 3;
            const my = (a[1] + b[1] + c[1]) / 3;
            const mz = (a[2] + b[2] + c[2]) / 3;
            const len = Math.hypot(mx, my, mz);
            verts.push([mx / len, my / len, mz / len]);
          }
        }
      }
    }

    // Two dual vertices share an edge iff their icosahedron faces share 2 vertices
    const edges: [number, number][] = [];
    for (let a = 0; a < faces.length; a++) {
      for (let b = a + 1; b < faces.length; b++) {
        let shared = 0;
        for (const v of faces[a]) {
          if (faces[b].includes(v)) shared++;
        }
        if (shared === 2) edges.push([a, b]);
      }
    }
    return { verts, edges };
  })();

  private smoothPitch = 0;
  private smoothYaw = 0;
  private smoothRoll = 0;

  /**
   * Geometry Tab: Live 3D Golden Icosahedron & Nested Dual Dodecahedron Sculpture.
   * Driven in real time by the user's 3D SO(3) head pose (pitch, yaw, roll) + hand pinch dual-morphism,
   * with perspective depth-sorted hidden-line rendering and a real-time orthographic floor shadow.
   */
  private drawPhyllotaxisParastichySpecimen(frame: TelemetryFrame): void {
    const ctx = this.geoCtx;
    const { w, h } = this.prepareCanvas(this.geometryCanvas, ctx, 380, 232);
    const tSec = frame.timestamp * 0.001;

    // Smoothly couple to live 3D SO(3) head orientation + gentle orbital drift
    const targetPitch = frame.face.detected ? (frame.face.pitchDeg * Math.PI) / 180 : 0.38;
    const targetYaw = frame.face.detected ? (frame.face.yawDeg * Math.PI) / 180 : 0;
    const targetRoll = frame.face.detected ? (frame.face.rollDeg * Math.PI) / 180 : 0;
    this.smoothPitch += (targetPitch - this.smoothPitch) * 0.14;
    this.smoothYaw += (targetYaw - this.smoothYaw) * 0.14;
    this.smoothRoll += (targetRoll - this.smoothRoll) * 0.14;

    const rx = this.smoothPitch * 1.15 + 0.34;
    const ry = this.smoothYaw * 1.35 + tSec * 0.42;
    const rz = this.smoothRoll * 0.85;

    // Live hand pinch smoothly breathes the nested Dual Dodecahedron scale (0.618 -> 0.92)
    const hand = frame.hands[0];
    const dualScale = hand
      ? 0.58 + Math.min(1, Math.max(0, (hand.pinchDistance - 0.04) / 0.24)) * 0.36
      : 0.68 + Math.sin(tSec * 1.1) * 0.08;

    const cx = w * 0.5;
    const cy = h * 0.44;
    const R = Math.min(w * 0.34, h * 0.34);
    const floorY = h - 28;
    const camDist = 3.4;

    const cX = Math.cos(rx), sX = Math.sin(rx);
    const cY = Math.cos(ry), sY = Math.sin(ry);
    const cZ = Math.cos(rz), sZ = Math.sin(rz);

    const rot3D = ([x, y, z]: [number, number, number], scale = 1): [number, number, number] => {
      const sx = x * scale, sy = y * scale, sz = z * scale;
      // Ry -> Rx -> Rz exact SO(3) matrix composition
      const x1 = sx * cY + sz * sY;
      const z1 = -sx * sY + sz * cY;
      const y2 = sy * cX - z1 * sX;
      const z2 = sy * sX + z1 * cX;
      const x3 = x1 * cZ - y2 * sZ;
      const y3 = x1 * sZ + y2 * cZ;
      return [x3, y3, z2];
    };

    const project = ([x, y, z]: [number, number, number]) => {
      const persp = camDist / (camDist - z);
      return {
        x: cx + x * R * persp,
        y: cy + y * R * persp,
        z,
        persp,
      };
    };

    // 1. Subtle isometric gallery floor plane beneath the hovering sculpture
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.ellipse(cx, floorY, R * 1.08, R * 0.24, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - R * 1.2, floorY);
    ctx.lineTo(cx + R * 1.2, floorY);
    ctx.stroke();

    // Rotate both exact polyhedra
    const icoRot = this.icoVerts.map((v) => rot3D(v, 1));
    const icoProj = icoRot.map(project);
    const dualRot = this.dualDodeca.verts.map((v) => rot3D(v, dualScale));
    const dualProj = dualRot.map(project);

    // 2. Real-time Orthographic Floor Shadow cast directly from the rotating 3D Icosahedron
    ctx.strokeStyle = 'rgba(17, 17, 17, 0.10)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (const [a, b] of this.icoEdges) {
      const pa = icoRot[a];
      const pb = icoRot[b];
      ctx.moveTo(cx + pa[0] * R * 0.92, floorY + pa[2] * R * 0.19);
      ctx.lineTo(cx + pb[0] * R * 0.92, floorY + pb[2] * R * 0.19);
    }
    ctx.stroke();

    // 3. Depth-sorted edges (back-to-front painter's order for crisp 3D spatial clarity)
    type RenderEdge = {
      ax: number; ay: number; bx: number; by: number;
      zAvg: number; isDual: boolean;
    };
    const renderEdges: RenderEdge[] = [];

    for (const [a, b] of this.icoEdges) {
      const pa = icoProj[a];
      const pb = icoProj[b];
      renderEdges.push({
        ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y,
        zAvg: (pa.z + pb.z) * 0.5,
        isDual: false,
      });
    }
    for (const [a, b] of this.dualDodeca.edges) {
      const pa = dualProj[a];
      const pb = dualProj[b];
      renderEdges.push({
        ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y,
        zAvg: (pa.z + pb.z) * 0.5,
        isDual: true,
      });
    }

    renderEdges.sort((e1, e2) => e1.zAvg - e2.zAvg);

    for (const e of renderEdges) {
      const depth = Math.max(0, Math.min(1, (e.zAvg + 1) * 0.5)); // 0 = far back, 1 = front
      if (e.isDual) {
        ctx.strokeStyle = `rgba(212, 56, 26, ${(0.18 + depth * 0.68).toFixed(2)})`;
        ctx.lineWidth = 0.65 + depth * 0.65;
        ctx.setLineDash(depth < 0.42 ? [2, 2.5] : []);
      } else {
        ctx.strokeStyle = `rgba(17, 17, 17, ${(0.14 + depth * 0.84).toFixed(2)})`;
        ctx.lineWidth = 0.65 + depth * 0.95;
        ctx.setLineDash(depth < 0.4 ? [2.5, 3] : []);
      }
      ctx.beginPath();
      ctx.moveTo(e.ax, e.ay);
      ctx.lineTo(e.bx, e.by);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 4. Depth-weighted Icosahedron vertices (exact golden vertices)
    for (const p of icoProj) {
      const depth = Math.max(0, Math.min(1, (p.z + 1) * 0.5));
      ctx.fillStyle = `rgba(17, 17, 17, ${(0.25 + depth * 0.75).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.3 + depth * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Crisp Swiss telemetry corner labels
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText('V=12  E=30  F=20  (χ=2)', 4, 12);
    ctx.fillText(`DUAL SCALE  λ=${dualScale.toFixed(2)}`, 4, h - 5);
    ctx.textAlign = 'right';
    ctx.fillText('φ = (1+√5)/2', w - 4, 12);
    ctx.fillText(
      frame.face.detected
        ? `SO(3) ${frame.face.yawDeg.toFixed(0)}°`
        : 'ORBITING',
      w - 4,
      h - 5
    );
  }

  /**
   * Playground — Lissajous Mode:
   * Exact orthogonal harmonic synthesis: horizontal sin(at+δ) on top + vertical sin(bt) on left
   * projecting dashed coordinates directly into the live Lissajous phase particle.
   */
  private drawLissajousHarmonicGenerator(
    nowMs: number,
    lissajous: { a: number; b: number; delta: number }
  ): void {
    const ctx = this.pgCtx;
    const { w, h } = this.prepareCanvas(this.playgroundCanvas, ctx, 380, 210);
    const { a, b, delta } = lissajous;
    const t = (nowMs * 0.0014) % (Math.PI * 2);

    // Layout: Top wave strip + Left wave strip + Main Lissajous square
    const waveStrip = 44;
    const pad = 16;
    const sqSize = Math.min(w - waveStrip - pad * 3, h - waveStrip - pad * 2.5);
    const boxX = pad + waveStrip + 14;
    const boxY = pad + waveStrip + 10;
    const cx = boxX + sqSize * 0.5;
    const cy = boxY + sqSize * 0.5;
    const R = sqSize * 0.44;

    // 1. Hairline bounding square & axes
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX, boxY, sqSize, sqSize);
    ctx.beginPath();
    ctx.moveTo(boxX, cy);
    ctx.lineTo(boxX + sqSize, cy);
    ctx.moveTo(cx, boxY);
    ctx.lineTo(cx, boxY + sqSize);
    ctx.stroke();

    // 2. Exact Lissajous curve (x = sin(a*u + delta), y = sin(b*u))
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    const steps = 360;
    for (let i = 0; i <= steps; i++) {
      const u = (i / steps) * Math.PI * 2;
      const px = cx + Math.sin(a * u + delta) * R;
      const py = cy + Math.sin(b * u) * R;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 3. Top Horizontal Sine Wave x(u) = sin(a*u + delta)
    const topMidY = pad + waveStrip * 0.5;
    const topAmp = waveStrip * 0.36;
    ctx.strokeStyle = RULE;
    ctx.beginPath();
    ctx.moveTo(boxX, topMidY);
    ctx.lineTo(boxX + sqSize, topMidY);
    ctx.stroke();

    ctx.strokeStyle = MUTED;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) {
      const frac = i / 100;
      const u = t - frac * Math.PI * 2;
      const wx = cx + Math.sin(a * u + delta) * R;
      const wy = topMidY - (frac - 0.5) * waveStrip * 0.78;
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();

    // 4. Left Vertical Sine Wave y(u) = sin(b*u)
    const leftMidX = pad + waveStrip * 0.5;
    ctx.strokeStyle = RULE;
    ctx.beginPath();
    ctx.moveTo(leftMidX, boxY);
    ctx.lineTo(leftMidX, boxY + sqSize);
    ctx.stroke();

    ctx.strokeStyle = MUTED;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) {
      const frac = i / 100;
      const u = t - frac * Math.PI * 2;
      const wx = leftMidX - (frac - 0.5) * waveStrip * 0.78;
      const wy = cy + Math.sin(b * u) * R;
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();

    // 5. Live Synchronized Projection Guides into the Active Particle
    const px = cx + Math.sin(a * t + delta) * R;
    const py = cy + Math.sin(b * t) * R;
    const topStartY = topMidY + waveStrip * 0.39;
    const leftStartX = leftMidX + waveStrip * 0.39;

    ctx.strokeStyle = 'rgba(212, 56, 26, 0.48)';
    ctx.lineWidth = 0.85;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(px, topStartY);
    ctx.lineTo(px, py);
    ctx.moveTo(leftStartX, py);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active harmonic nodes
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(px, topStartY, 2.2, 0, Math.PI * 2);
    ctx.arc(leftStartX, py, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = SIGNAL;
    ctx.beginPath();
    ctx.arc(px, py, 3.6, 0, Math.PI * 2);
    ctx.fill();

    // Crisp Swiss specimen annotations
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText(`x(t) = sin(${a}t + ${(delta % (Math.PI * 2)).toFixed(1)})`, boxX, 11);
    ctx.fillText(`y(t) = sin(${b}t)`, pad, boxY + sqSize + 14);
    ctx.textAlign = 'right';
    ctx.fillText(`a:b = ${a}:${b}`, boxX + sqSize, boxY + sqSize + 14);
    void topAmp;
  }

  /**
   * Playground — Rhodonea Rose Mode:
   * Exact polar sweep r(θ) = cos(n/d · θ) on left + Cartesian radial wave r(θ) with zero-crossings on right.
   */
  private drawRhodoneaPolarScope(nowMs: number, rose: { n: number; d: number }): void {
    const ctx = this.pgCtx;
    const { w, h } = this.prepareCanvas(this.playgroundCanvas, ctx, 380, 210);
    const { n, d } = rose;
    const k = n / d;
    const maxTheta = Math.PI * 2 * d;
    const thetaNow = ((nowMs * 0.0012) % 1) * maxTheta;

    // Left: Polar Coordinate Plane
    const polarW = Math.min(w * 0.52, h - 18);
    const cx = polarW * 0.5 + 8;
    const cy = h * 0.5 + 4;
    const R = polarW * 0.42;

    ctx.strokeStyle = RULE;
    ctx.lineWidth = 0.85;
    for (const frac of [0.5, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let s = 0; s < 6; s++) {
      const a = (s * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * R, cy - Math.sin(a) * R);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }

    // Exact Rhodonea Rose curve
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    const steps = 420;
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * maxTheta;
      const r = Math.cos(k * th) * R;
      const px = cx + r * Math.cos(th);
      const py = cy + r * Math.sin(th);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Live polar radius vector
    const rNow = Math.cos(k * thetaNow) * R;
    const tipX = cx + rNow * Math.cos(thetaNow);
    const tipY = cy + rNow * Math.sin(thetaNow);

    ctx.strokeStyle = SIGNAL;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.fillStyle = SIGNAL;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.4, 0, Math.PI * 2);
    ctx.fill();

    // Right: Cartesian r(θ) = cos(n/d · θ) Wave + Exact Zero Crossings
    const gx = polarW + 24;
    const gw = w - gx - 10;
    const gMidY = cy;
    const gAmp = R * 0.72;

    ctx.strokeStyle = RULE_STRONG;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(gx, gMidY);
    ctx.lineTo(gx + gw, gMidY);
    ctx.moveTo(gx, gMidY - gAmp);
    ctx.lineTo(gx, gMidY + gAmp);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const frac = i / 180;
      const th = frac * maxTheta;
      const val = Math.cos(k * th);
      const wx = gx + frac * gw;
      const wy = gMidY - val * gAmp;
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();

    // Synchronized point on Cartesian wave
    const prog = thetaNow / maxTheta;
    const wxNow = gx + prog * gw;
    const wyNow = gMidY - Math.cos(k * thetaNow) * gAmp;

    ctx.strokeStyle = 'rgba(212, 56, 26, 0.45)';
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(wxNow, gMidY);
    ctx.lineTo(wxNow, wyNow);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = SIGNAL;
    ctx.beginPath();
    ctx.arc(wxNow, wyNow, 3.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText(`POLAR  k = ${n}/${d}`, 8, 12);
    ctx.fillText(`r(θ) ∈ [-1, 1]`, gx, 12);
    ctx.fillText(`θ = ${(thetaNow % (Math.PI * 2)).toFixed(2)} rad`, gx, h - 8);
  }

  /**
   * Playground — Single Stroke Mode:
   * Live complex-plane top-6 rotating phasor sum + exact discrete stem spectrum |X_k|.
   */
  private drawSingleStrokeSpectrum(nowMs: number, sketch: LiveSketchTelemetry): void {
    const ctx = this.pgCtx;
    const { w, h } = this.prepareCanvas(this.playgroundCanvas, ctx, 380, 210);
    const terms = sketch.activeTerms;
    const hasTerms = terms.length > 0;
    const tAngle = hasTerms ? sketch.activePhaseAngle : (nowMs * 0.0014) % (Math.PI * 2);

    // Left: Complex Plane (Re / Im) Top-6 Phasor Chain
    const planeW = Math.min(w * 0.46, h - 22);
    const cx = planeW * 0.5 + 8;
    const cy = h * 0.5 + 4;
    const maxR = planeW * 0.4;

    ctx.strokeStyle = RULE;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(cx - maxR - 6, cy);
    ctx.lineTo(cx + maxR + 6, cy);
    ctx.moveTo(cx, cy - maxR - 6);
    ctx.lineTo(cx, cy + maxR + 6);
    ctx.stroke();

    if (hasTerms) {
      const topN = Math.min(6, terms.length);
      let ampSum = 0;
      for (let i = 0; i < topN; i++) ampSum += terms[i].amp;
      const scale = maxR / Math.max(1e-4, ampSum);

      let px = cx;
      let py = cy;
      for (let i = 0; i < topN; i++) {
        const term = terms[i];
        const r = term.amp * scale;
        const ang = term.freq * tAngle + term.phase;
        const nx = px + r * Math.cos(ang);
        const ny = py + r * Math.sin(ang);

        ctx.strokeStyle = i === 0 ? RULE_STRONG : RULE;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = i === 0 ? INK : MUTED;
        ctx.lineWidth = i === 0 ? 1.25 : 0.9;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        px = nx;
        py = ny;
      }

      ctx.fillStyle = SIGNAL;
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Clean idle unit circle e^(iθ) on Re/Im plane
      ctx.strokeStyle = RULE_STRONG;
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 0.78, 0, Math.PI * 2);
      ctx.stroke();

      const ux = cx + Math.cos(tAngle) * maxR * 0.78;
      const uy = cy - Math.sin(tAngle) * maxR * 0.78;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ux, uy);
      ctx.stroke();

      ctx.fillStyle = SIGNAL;
      ctx.beginPath();
      ctx.arc(ux, uy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Right: Exact Discrete Mathematical Stem Plot |X_k| (lines + dots, textbook Fourier style)
    const sx = planeW + 24;
    const sw = w - sx - 10;
    const baseY = h - 26;
    const plotH = h - 54;

    ctx.strokeStyle = RULE_STRONG;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, baseY);
    ctx.lineTo(sx + sw, baseY);
    ctx.stroke();

    const kRange = 6; // k = -6 .. +6
    const totalBins = kRange * 2 + 1;
    const ampByFreq = new Map<number, number>();
    let maxAmp = 1e-4;
    for (const term of terms) {
      if (Math.abs(term.freq) <= kRange) {
        ampByFreq.set(term.freq, term.amp);
        if (term.amp > maxAmp) maxAmp = term.amp;
      }
    }

    ctx.font = '400 8.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    for (let k = -kRange; k <= kRange; k++) {
      const idx = k + kRange;
      const bx = sx + ((idx + 0.5) / totalBins) * sw;
      const amp = hasTerms ? ampByFreq.get(k) ?? 0 : Math.exp(-Math.abs(k) * 0.55) * 0.25;
      const norm = hasTerms ? amp / maxAmp : amp;
      const stemH = Math.max(2, norm * plotH);

      ctx.strokeStyle = k === 0 ? RULE_STRONG : INK;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(bx, baseY);
      ctx.lineTo(bx, baseY - stemH);
      ctx.stroke();

      ctx.fillStyle = Math.abs(k) === 1 && hasTerms ? SIGNAL : INK;
      ctx.beginPath();
      ctx.arc(bx, baseY - stemH, 2.2, 0, Math.PI * 2);
      ctx.fill();

      if (k % 3 === 0) {
        ctx.fillStyle = MUTED;
        ctx.fillText(`${k}`, bx, baseY + 12);
      }
    }

    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText('COMPLEX PLANE  ℂ', 8, 12);
    ctx.fillText('DISCRETE SPECTRUM  |X_k|', sx, 12);
  }

  /**
   * Playground — Multi Stroke Mode:
   * Left: Exact unit-square multi-stroke spatial blueprint highlighting active stroke m.
   * Right: 2×3 Swiss Harmonic Phase-Wheel Matrix showing top 6 live rotating complex phasors.
   */
  private drawMultiStrokePhaseMatrix(nowMs: number, sketch: LiveSketchTelemetry): void {
    const ctx = this.pgCtx;
    const { w, h } = this.prepareCanvas(this.playgroundCanvas, ctx, 380, 210);
    const tSec = nowMs * 0.001;

    // Left: Unit-Square Multi-Stroke Spatial Blueprint [0,1]^2
    const mapSize = Math.min(w * 0.44, h - 34);
    const mx = 8;
    const my = 22;

    ctx.strokeStyle = RULE_STRONG;
    ctx.lineWidth = 0.9;
    ctx.strokeRect(mx, my, mapSize, mapSize);

    // Subtle 2×2 coordinate crosshairs
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(mx + mapSize * 0.5, my);
    ctx.lineTo(mx + mapSize * 0.5, my + mapSize);
    ctx.moveTo(mx, my + mapSize * 0.5);
    ctx.lineTo(mx + mapSize, my + mapSize * 0.5);
    ctx.stroke();

    // Draw all recorded strokes scaled faithfully into the unit square
    for (let s = 0; s < sketch.drawnStrokes.length; s++) {
      const pts = sketch.drawnStrokes[s].points;
      if (pts.length < 2) continue;
      const isCurrent = sketch.isPlaying && s === sketch.activeSolvedIdx;

      ctx.strokeStyle = isCurrent ? SIGNAL : INK;
      ctx.lineWidth = isCurrent ? 1.75 : 1.05;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = mx + pts[i].x * mapSize;
        const py = my + pts[i].y * mapSize;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Active live stroke being written right now
    if (sketch.activeStroke.length > 1) {
      ctx.strokeStyle = SIGNAL;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < sketch.activeStroke.length; i++) {
        const px = mx + sketch.activeStroke[i].x * mapSize;
        const py = my + sketch.activeStroke[i].y * mapSize;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Right: 2×3 Rotating Harmonic Phase-Wheel Matrix (top 6 DFT harmonics of active stroke)
    const gx = mx + mapSize + 18;
    const gw = w - gx - 6;
    const cols = 3;
    const rows = 2;
    const cellW = gw / cols;
    const cellH = (h - 26) / rows;
    const wheelR = Math.min(cellW, cellH) * 0.34;
    const terms = sketch.activeTerms;
    const maxAmp = Math.max(1e-4, terms[0]?.amp ?? 1);

    ctx.font = '400 8.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';

    for (let idx = 0; idx < 6; idx++) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const wx = gx + (col + 0.5) * cellW;
      const wy = my + (row + 0.5) * cellH - 2;

      const term = terms[idx];
      const freq = term ? term.freq : idx + 1;
      const phase = term ? term.phase : 0;
      const ampFrac = term ? Math.max(0.28, term.amp / maxAmp) : 0.72 - idx * 0.08;
      const ang = sketch.isPlaying && term
        ? freq * sketch.activePhaseAngle + phase
        : tSec * (idx + 1) * 0.7;

      // Outer reference circle
      ctx.strokeStyle = RULE_STRONG;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(wx, wy, wheelR, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating phasor vector scaled by true normalized amplitude |X_k| / |X_0|
      const vx = wx + Math.cos(ang) * wheelR * ampFrac;
      const vy = wy + Math.sin(ang) * wheelR * ampFrac;

      ctx.strokeStyle = idx === 0 && sketch.isPlaying ? SIGNAL : INK;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(vx, vy);
      ctx.stroke();

      ctx.fillStyle = idx === 0 ? SIGNAL : INK;
      ctx.beginPath();
      ctx.arc(vx, vy, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = MUTED;
      ctx.fillText(`ω=${freq >= 0 ? '+' : ''}${freq}`, wx, wy + wheelR + 10);
    }

    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText(`BLUEPRINT  M=${sketch.drawnStrokes.length}`, mx, 12);
    ctx.fillText('HARMONIC PHASORS', gx, 12);
  }
}

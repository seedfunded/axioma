import type { BlinkPulse, PlaygroundState, TelemetryFrame, Vec2 } from '../types';
import {
  buildPresetCurve,
  computeComplexDFT,
  resampleCentered,
  type EpicycleTerm,
} from '../math/fourier';
import { sampleLissajous, sampleRose } from '../math/parametric';

const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';

export class PlaygroundLayerRenderer {
  private epicycles: EpicycleTerm[] = [];
  private epicycleTime = 0;
  private epicycleTrace: Vec2[] = [];
  private wasPinchingToDraw = false;
  private rawAirStroke: Vec2[] = [];
  private blinkPulses: BlinkPulse[] = [];

  public liveLissajous = { a: 3, b: 2, delta: Math.PI / 2 };
  public liveRose = { n: 5, d: 3 };

  constructor() {
    this.loadPreset('trefoil');
  }

  public loadPreset(kind: 'trefoil' | 'lemniscate'): void {
    const pts = buildPresetCurve(kind, 96);
    this.epicycles = computeComplexDFT(pts);
    this.epicycleTime = 0;
    this.epicycleTrace = [];
    this.rawAirStroke = [];
  }

  public clearEpicycles(): void {
    this.epicycles = [];
    this.epicycleTrace = [];
    this.rawAirStroke = [];
    this.epicycleTime = 0;
  }

  public spawnBlinkPulse(leftEye: Vec2, rightEye: Vec2, nowMs: number): void {
    this.blinkPulses.push(
      { x: leftEye.x, y: leftEye.y, bornAt: nowMs, maxRadius: 0.24 },
      { x: rightEye.x, y: rightEye.y, bornAt: nowMs, maxRadius: 0.24 }
    );
  }

  public render(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    if (state.blinkPulsesEnabled) {
      this.drawBlinkPulses(ctx, w, h, frame.timestamp);
    }

    if (state.mode === 'lissajous') {
      this.drawLissajous(ctx, w, h, frame, state);
    } else if (state.mode === 'rose') {
      this.drawRose(ctx, w, h, frame, state);
    } else {
      this.drawEpicycles(ctx, w, h, frame, state);
    }
  }

  private drawBlinkPulses(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    nowMs: number
  ): void {
    const duration = 1100;
    this.blinkPulses = this.blinkPulses.filter((p) => nowMs - p.bornAt < duration);

    ctx.save();
    for (const pulse of this.blinkPulses) {
      const t = (nowMs - pulse.bornAt) / duration;
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = ease * pulse.maxRadius * Math.min(w, h);
      const alpha = (1 - t) * 0.8;

      const cx = pulse.x * w;
      const cy = pulse.y * h;

      // Concentric geodesic rings
      ctx.strokeStyle = `rgba(217, 78, 42, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(239, 236, 228, ${(alpha * 0.45).toFixed(2)})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.618, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLissajous(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    const primaryHand = frame.hands[0];
    const tSec = frame.timestamp * 0.001;

    // Pinch controls frequency a (1..7), hand Y controls b (1..6), hand X + blink controls phase
    let a = 3;
    let b = 2;
    let delta = tSec * 0.65 + state.blinkPhaseStep * (Math.PI / 4);
    let cx = w * 0.5;
    let cy = h * 0.5;
    let radius = Math.min(w, h) * 0.28;

    if (primaryHand) {
      const pinchNorm = Math.min(1, Math.max(0, (primaryHand.pinchDistance - 0.02) / 0.22));
      a = Math.max(1, Math.min(7, Math.round(1 + pinchNorm * 6)));
      b = Math.max(1, Math.min(6, Math.round(1 + (1 - primaryHand.palmCenter.y) * 5)));
      delta = primaryHand.palmCenter.x * Math.PI * 2 + state.blinkPhaseStep * (Math.PI / 4);
      cx = primaryHand.palmCenter.x * w;
      cy = primaryHand.palmCenter.y * h;
      radius = Math.min(w, h) * (0.18 + pinchNorm * 0.16);
    }

    this.liveLissajous = { a, b, delta };
    const pts = sampleLissajous({ a, b, delta, scale: radius }, 420);

    ctx.save();
    // Drafting bounding crosshair
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.14)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.beginPath();
    ctx.moveTo(cx - radius - 10, cy);
    ctx.lineTo(cx + radius + 10, cy);
    ctx.moveTo(cx, cy - radius - 10);
    ctx.lineTo(cx, cy + radius + 10);
    ctx.stroke();

    // Curve
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = cx + pts[i].x * radius;
      const py = cy + pts[i].y * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Animated harmonic tracer bead
    const beadT = (tSec * 1.4) % (Math.PI * 2);
    const bx = cx + Math.sin(a * beadT + delta) * radius;
    const by = cy + Math.sin(b * beadT) * radius;
    ctx.fillStyle = CARMINE;
    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Annotation
    ctx.fillStyle = OCHRE;
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillText(
      `LISSAJOUS  a:b = ${a}:${b}  δ = ${(delta % (Math.PI * 2)).toFixed(2)} rad`,
      cx - radius,
      cy - radius - 10
    );
    ctx.restore();
  }

  private drawRose(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    const primaryHand = frame.hands[0];
    const tSec = frame.timestamp * 0.001;

    let n = 5 + (state.blinkPhaseStep % 4);
    let d = 3;
    let cx = w * 0.5;
    let cy = h * 0.5;
    let radius = Math.min(w, h) * 0.28;
    let rotation = tSec * 0.25;

    if (primaryHand) {
      const pinchNorm = Math.min(1, Math.max(0, (primaryHand.pinchDistance - 0.02) / 0.22));
      n = Math.max(2, Math.min(9, Math.round(2 + pinchNorm * 7)));
      d = Math.max(1, Math.min(7, Math.round(1 + (1 - primaryHand.palmCenter.y) * 6)));
      cx = primaryHand.palmCenter.x * w;
      cy = primaryHand.palmCenter.y * h;
      radius = Math.min(w, h) * (0.18 + pinchNorm * 0.16);
      rotation = primaryHand.palmCenter.x * Math.PI + tSec * 0.2;
    }

    this.liveRose = { n, d };
    const pts = sampleRose({ n, d, rotation, scale: radius }, 480);

    ctx.save();
    // Polar reticle rings
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.12)';
    ctx.lineWidth = 0.75;
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rose curve
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = cx + pts[i].x * radius;
      const py = cy + pts[i].y * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = CELADON;
    ctx.lineWidth = 1.7;
    ctx.stroke();

    ctx.fillStyle = OCHRE;
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillText(`RHODONEA  r = cos(${n}/${d} · θ)`, cx - radius, cy - radius - 10);
    ctx.restore();
  }

  private drawEpicycles(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    const primaryHand = frame.hands[0];

    // Pinch thumb + index to air-draw a custom Fourier stroke!
    const isPinching = primaryHand ? primaryHand.pinchDistance < 0.065 : false;
    state.isDrawingStroke = isPinching;

    if (isPinching && primaryHand) {
      if (!this.wasPinchingToDraw) {
        this.rawAirStroke = [];
      }
      const pt = { x: primaryHand.indexTip.x, y: primaryHand.indexTip.y };
      const last = this.rawAirStroke[this.rawAirStroke.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.008) {
        this.rawAirStroke.push(pt);
      }
    } else if (this.wasPinchingToDraw && this.rawAirStroke.length >= 12) {
      // Finished stroke -> compute real complex DFT
      const resampled = resampleCentered(this.rawAirStroke, 96);
      if (resampled.length >= 12) {
        this.epicycles = computeComplexDFT(resampled);
        this.epicycleTime = 0;
        this.epicycleTrace = [];
      }
    }
    this.wasPinchingToDraw = isPinching;

    // Draw in-progress air stroke
    if (isPinching && this.rawAirStroke.length > 1) {
      ctx.save();
      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < this.rawAirStroke.length; i++) {
        const px = this.rawAirStroke[i].x * w;
        const py = this.rawAirStroke[i].y * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = CARMINE;
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillText('● RECORDING AIR STROKE — RELEASE PINCH TO SOLVE DFT', 24, h - 24);
      ctx.restore();
      return;
    }

    if (this.epicycles.length === 0) return;

    const scale = Math.min(w, h);
    let x = w * 0.5;
    let y = h * 0.5;
    const harmonicLimit = Math.min(state.epicycleHarmonics, this.epicycles.length);

    ctx.save();
    for (let i = 0; i < harmonicLimit; i++) {
      const term = this.epicycles[i];
      const prevX = x;
      const prevY = y;
      const r = term.amp * scale;
      const angle = term.freq * this.epicycleTime + term.phase;
      x += r * Math.cos(angle);
      y += r * Math.sin(angle);

      if (r > 1.5) {
        ctx.strokeStyle = 'rgba(239, 236, 228, 0.22)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(prevX, prevY, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(200, 162, 90, 0.55)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
    }

    this.epicycleTrace.unshift({ x, y });
    if (this.epicycleTrace.length > 260) this.epicycleTrace.pop();

    // Draw reconstructed DFT curve
    if (this.epicycleTrace.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < this.epicycleTrace.length; i++) {
        const p = this.epicycleTrace[i];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Pen tip
    ctx.fillStyle = CARMINE;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = OCHRE;
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillText(
      `FOURIER EPICYCLES  K = ${harmonicLimit} HARMONICS  (PINCH INDEX+THUMB TO AIR-DRAW)`,
      24,
      h - 24
    );
    ctx.restore();

    const dt = (Math.PI * 2) / Math.max(96, this.epicycles.length * 1.4);
    this.epicycleTime += dt;
    if (this.epicycleTime >= Math.PI * 2) {
      this.epicycleTime = 0;
    }
  }
}

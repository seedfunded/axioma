import type { BlinkPulse, PlaygroundState, TelemetryFrame, Vec2, VideoViewport } from '../types';
import {
  buildPresetCurve,
  computeComplexDFT,
  resampleWithCenter,
  type EpicycleTerm,
} from '../math/fourier';
import { sampleLissajous, sampleRose } from '../math/parametric';

const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';
const HALO = 'rgba(12, 13, 14, 0.72)';

interface SolvedStroke {
  center: Vec2; // screen-space normalized to viewport (0..1, 0..1)
  terms: EpicycleTerm[];
  trace: Vec2[];
}

interface AirButtonRect {
  id: 'toggle-fourier' | 'clear-sketch';
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export class PlaygroundLayerRenderer {
  // Default preset epicycles (used when sketchMode === 'off' && mode === 'epicycles')
  private presetEpicycles: EpicycleTerm[] = [];
  private presetTime = 0;
  private presetTrace: Vec2[] = [];

  // Multi-stroke & single-stroke Fourier Sketch state (normalized 0..1 in video space)
  private drawnStrokes: Vec2[][] = [];
  private activeStroke: Vec2[] = [];
  private wasPinching = false;

  // Solved multi-stroke Fourier epicycles
  private solvedStrokes: SolvedStroke[] = [];
  private activeSolvedIdx = 0;
  private solvedStep = 0;

  // Live on-camera air-touch button dwell state
  private hoveredButtonId: AirButtonRect['id'] | null = null;
  private hoverStartMs = 0;
  private lastTriggerMs = 0;
  private readonly dwellMs = 550; // 0.55s finger hover activates spatial button
  private readonly cooldownMs = 950;

  private blinkPulses: BlinkPulse[] = [];

  public liveLissajous = { a: 3, b: 2, delta: Math.PI / 2 };
  public liveRose = { n: 5, d: 3 };

  constructor() {
    this.loadPreset('trefoil');
  }

  public loadPreset(kind: 'trefoil' | 'lemniscate'): void {
    const pts = buildPresetCurve(kind, 96);
    this.presetEpicycles = computeComplexDFT(pts);
    this.presetTime = 0;
    this.presetTrace = [];
  }

  public clearEpicycles(): void {
    this.drawnStrokes = [];
    this.activeStroke = [];
    this.solvedStrokes = [];
    this.activeSolvedIdx = 0;
    this.solvedStep = 0;
  }

  public toggleFourierPlayback(state: PlaygroundState): void {
    if (state.sketchPlaying) {
      state.sketchPlaying = false;
      return;
    }
    this.solveDrawnStrokes(state);
  }

  private solveDrawnStrokes(state: PlaygroundState): void {
    const valid = this.drawnStrokes.filter((s) => s.length >= 6);
    if (valid.length === 0) {
      state.sketchPlaying = false;
      return;
    }

    this.solvedStrokes = [];
    for (const raw of valid) {
      const sampleCount = Math.max(48, Math.min(96, Math.round(raw.length * 1.4)));
      const res = resampleWithCenter(raw, sampleCount);
      if (!res) continue;
      const terms = computeComplexDFT(res.centered);
      this.solvedStrokes.push({
        center: res.center,
        terms,
        trace: [],
      });
    }

    if (this.solvedStrokes.length > 0) {
      this.activeSolvedIdx = 0;
      this.solvedStep = 0;
      state.sketchPlaying = true;
    }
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
    vp: VideoViewport,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    if (state.blinkPulsesEnabled) {
      this.drawBlinkPulses(ctx, vp, frame.timestamp);
    }

    state.sketchStrokeCount = this.drawnStrokes.length;

    // If Single-Stroke or Multi-Stroke Sketch mode is active, run the live air-sketch + on-camera buttons!
    if (state.sketchMode !== 'off') {
      this.renderFourierSketchMode(ctx, w, h, vp, frame, state);
      return;
    }

    // Otherwise run the clean default Playground modes
    if (state.mode === 'lissajous') {
      this.drawLissajous(ctx, w, h, vp, frame, state);
    } else if (state.mode === 'rose') {
      this.drawRose(ctx, w, h, vp, frame, state);
    } else {
      this.drawPresetEpicycles(ctx, w, h, state);
    }
  }

  /**
   * Interactive Single-Stroke & Multi-Stroke Air-Draw Fourier Sketch with
   * live on-camera spatial touch buttons (START/STOP FOURIER + CLEAR).
   */
  private renderFourierSketchMode(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    vp: VideoViewport,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    const nowMs = frame.timestamp;
    const primaryHand = frame.hands[0];

    // Define live on-camera spatial buttons (top-right inside camera viewport)
    const btnW = 164;
    const btnH = 44;
    const btnX = w - btnW - 26;
    const buttons: AirButtonRect[] = [
      {
        id: 'toggle-fourier',
        x: btnX,
        y: 54,
        w: btnW,
        h: btnH,
        label: state.sketchPlaying ? '■ STOP FOURIER' : '▶ START FOURIER',
      },
      {
        id: 'clear-sketch',
        x: btnX,
        y: 54 + btnH + 12,
        w: btnW,
        h: btnH - 4,
        label: '✕ CLEAR STROKES',
      },
    ];

    const fingerPt = primaryHand
      ? {
          x: vp.dx + primaryHand.indexTip.x * vp.drawW,
          y: vp.dy + primaryHand.indexTip.y * vp.drawH,
        }
      : null;

    // 1. Check live fingertip interaction with on-camera spatial buttons
    let overAnyButton = false;
    let dwellProgress = 0;

    if (fingerPt) {
      const hitBtn = buttons.find(
        (b) =>
          fingerPt.x >= b.x &&
          fingerPt.x <= b.x + b.w &&
          fingerPt.y >= b.y &&
          fingerPt.y <= b.y + b.h
      );

      if (hitBtn) {
        overAnyButton = true;
        if (this.hoveredButtonId !== hitBtn.id) {
          this.hoveredButtonId = hitBtn.id;
          this.hoverStartMs = nowMs;
        }
        const elapsed = nowMs - this.hoverStartMs;
        dwellProgress = Math.min(1, elapsed / this.dwellMs);

        if (elapsed >= this.dwellMs && nowMs - this.lastTriggerMs > this.cooldownMs) {
          this.lastTriggerMs = nowMs;
          this.hoverStartMs = nowMs;
          if (hitBtn.id === 'toggle-fourier') {
            this.toggleFourierPlayback(state);
          } else if (hitBtn.id === 'clear-sketch') {
            this.clearEpicycles();
            state.sketchPlaying = false;
          }
        }
      } else {
        this.hoveredButtonId = null;
      }
    } else {
      this.hoveredButtonId = null;
    }

    // 2. Air-drawing logic (only when not hovering over an on-camera spatial button and not playing Fourier)
    const isPinching = !overAnyButton && !!primaryHand && primaryHand.pinchDistance < 0.085;
    state.isDrawingStroke = isPinching && !state.sketchPlaying;

    if (!state.sketchPlaying) {
      if (isPinching && primaryHand) {
        if (!this.wasPinching) {
          // Starting a fresh stroke
          if (state.sketchMode === 'single') {
            this.drawnStrokes = [];
          }
          this.activeStroke = [];
        }
        const pt = { x: primaryHand.indexTip.x, y: primaryHand.indexTip.y };
        const last = this.activeStroke[this.activeStroke.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.007) {
          this.activeStroke.push(pt);
        }
      } else if (this.wasPinching && this.activeStroke.length >= 6) {
        this.drawnStrokes.push(this.activeStroke);
        this.activeStroke = [];
        state.sketchStrokeCount = this.drawnStrokes.length;
      }
    }
    this.wasPinching = isPinching;

    // 3. Render either the recorded strokes (drawing phase) OR the live Multi-Stroke Fourier Epicycles!
    if (state.sketchPlaying && this.solvedStrokes.length > 0) {
      this.drawSolvedMultiStrokeFourier(ctx, vp, state);
    } else {
      this.drawRecordedStrokes(ctx, vp, state);
    }

    // 4. Render Live On-Camera Spatial Buttons (right on top of camera viewport!)
    this.drawSpatialButtons(ctx, buttons, state, dwellProgress);

    // 5. Render Live Fingertip Precision Reticle Cursor
    if (fingerPt) {
      this.drawFingertipCursor(ctx, fingerPt, isPinching && !state.sketchPlaying, overAnyButton, dwellProgress);
    }

    // 6. Clean status strip at bottom-left
    ctx.save();
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    const modeLabel = state.sketchMode === 'multi' ? 'MULTI-STROKE' : 'SINGLE-STROKE';
    const statusText = state.sketchPlaying
      ? `FOURIER ACTIVE · ${this.solvedStrokes.length} STROKE${this.solvedStrokes.length > 1 ? 'S' : ''} · HOLD FINGER ON STOP TO EDIT`
      : isPinching
        ? `● DRAWING ${modeLabel} — RELEASE PINCH TO END STROKE`
        : `${modeLabel} READY (${this.drawnStrokes.length} SAVED) — PINCH TO DRAW · HOVER FINGER ON START FOURIER`;

    const tw = ctx.measureText(statusText).width;
    ctx.fillStyle = 'rgba(12, 13, 14, 0.78)';
    ctx.fillRect(20, h - 38, tw + 18, 22);
    ctx.strokeStyle = isPinching ? CARMINE : 'rgba(200, 162, 90, 0.5)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(20, h - 38, tw + 18, 22);
    ctx.fillStyle = isPinching ? CARMINE : OCHRE;
    ctx.fillText(statusText, 29, h - 23);
    ctx.restore();
  }

  private drawRecordedStrokes(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    _state: PlaygroundState
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Saved strokes
    for (let s = 0; s < this.drawnStrokes.length; s++) {
      const stroke = this.drawnStrokes[s];
      if (stroke.length < 2) continue;

      ctx.beginPath();
      for (let i = 0; i < stroke.length; i++) {
        const px = vp.dx + stroke[i].x * vp.drawW;
        const py = vp.dy + stroke[i].y * vp.drawH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 4.2;
      ctx.stroke();

      ctx.strokeStyle = s % 2 === 0 ? IVORY : OCHRE;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // Active stroke currently being pinched/drawn
    if (this.activeStroke.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < this.activeStroke.length; i++) {
        const px = vp.dx + this.activeStroke[i].x * vp.drawW;
        const py = vp.dy + this.activeStroke[i].y * vp.drawH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 4.6;
      ctx.stroke();

      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 2.3;
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Sequentially reconstructs every recorded stroke at its exact original position
   * using independent complex DFT epicycle chains (zero jump-ringing between strokes!).
   */
  private drawSolvedMultiStrokeFourier(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    state: PlaygroundState
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Faint ghost of original strokes as reference
    for (const stroke of this.drawnStrokes) {
      if (stroke.length < 2) continue;
      ctx.beginPath();
      for (let i = 0; i < stroke.length; i++) {
        const px = vp.dx + stroke[i].x * vp.drawW;
        const py = vp.dy + stroke[i].y * vp.drawH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(239, 236, 228, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Draw already-completed traces for previous strokes
    for (let s = 0; s < this.solvedStrokes.length; s++) {
      const st = this.solvedStrokes[s];
      if (st.trace.length < 2) continue;
      ctx.beginPath();
      for (let i = 0; i < st.trace.length; i++) {
        const p = st.trace[i];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 3.8;
      ctx.stroke();
      ctx.strokeStyle = s % 2 === 0 ? IVORY : CELADON;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // Advance & render rotating epicycle chain for the currently active stroke
    const current = this.solvedStrokes[this.activeSolvedIdx];
    if (current && current.terms.length > 0) {
      const N = current.terms.length;
      const tAngle = (this.solvedStep / N) * Math.PI * 2;
      const harmonicLimit = Math.min(state.epicycleHarmonics, N);

      let x = vp.dx + current.center.x * vp.drawW;
      let y = vp.dy + current.center.y * vp.drawH;

      for (let i = 0; i < harmonicLimit; i++) {
        const term = current.terms[i];
        const prevX = x;
        const prevY = y;
        const angle = term.freq * tAngle + term.phase;
        const rx = term.amp * vp.drawW;
        const ry = term.amp * vp.drawH;
        x += rx * Math.cos(angle);
        y += ry * Math.sin(angle);

        const rVis = (rx + ry) * 0.5;
        if (rVis > 1.8) {
          ctx.strokeStyle = 'rgba(239, 236, 228, 0.24)';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.ellipse(prevX, prevY, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(200, 162, 90, 0.62)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
      }

      current.trace.push({ x, y });

      // Luminous pen tip
      ctx.fillStyle = CARMINE;
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      this.solvedStep += 1;
      if (this.solvedStep >= N) {
        this.solvedStep = 0;
        this.activeSolvedIdx += 1;
        if (this.activeSolvedIdx >= this.solvedStrokes.length) {
          // Completed full multi-stroke pass -> reset traces and loop cleanly
          this.activeSolvedIdx = 0;
          for (const st of this.solvedStrokes) st.trace = [];
        }
      }
    }

    ctx.restore();
  }

  private drawSpatialButtons(
    ctx: CanvasRenderingContext2D,
    buttons: AirButtonRect[],
    state: PlaygroundState,
    dwellProgress: number
  ): void {
    ctx.save();
    for (const btn of buttons) {
      const isHovered = this.hoveredButtonId === btn.id;
      const isPrimary = btn.id === 'toggle-fourier';
      const isActive = isPrimary && state.sketchPlaying;
      const disabled = isPrimary && !state.sketchPlaying && this.drawnStrokes.length === 0;

      // Backing plate
      ctx.fillStyle = isActive
        ? 'rgba(217, 78, 42, 0.28)'
        : isHovered
          ? 'rgba(200, 162, 90, 0.22)'
          : 'rgba(12, 13, 14, 0.78)';
      ctx.fillRect(btn.x, btn.y, btn.w, btn.h);

      // Dwell progress fill bar inside button as user holds finger on it
      if (isHovered && dwellProgress > 0 && !disabled) {
        ctx.fillStyle = isActive ? 'rgba(217, 78, 42, 0.55)' : 'rgba(200, 162, 90, 0.45)';
        ctx.fillRect(btn.x, btn.y, btn.w * dwellProgress, btn.h);
      }

      // Crisp architectural double-hairline border
      ctx.strokeStyle = disabled
        ? 'rgba(239, 236, 228, 0.18)'
        : isActive
          ? CARMINE
          : isHovered
            ? OCHRE
            : 'rgba(239, 236, 228, 0.45)';
      ctx.lineWidth = isHovered || isActive ? 1.4 : 0.9;
      ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

      // Label
      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = disabled ? 'rgba(239, 236, 228, 0.35)' : IVORY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(btn.label, btn.x + btn.w * 0.5, btn.y + btn.h * 0.5);
    }
    ctx.restore();
  }

  private drawFingertipCursor(
    ctx: CanvasRenderingContext2D,
    pt: Vec2,
    isDrawing: boolean,
    isHoveringBtn: boolean,
    dwellProgress: number
  ): void {
    ctx.save();
    const r = isDrawing ? 7 : isHoveringBtn ? 14 : 10;

    ctx.strokeStyle = HALO;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isDrawing ? CARMINE : isHoveringBtn ? OCHRE : IVORY;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Radial dwell arc around fingertip when hovering a spatial button
    if (isHoveringBtn && dwellProgress > 0) {
      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(
        pt.x,
        pt.y,
        r + 4,
        -Math.PI / 2,
        -Math.PI / 2 + dwellProgress * Math.PI * 2
      );
      ctx.stroke();
    }

    ctx.fillStyle = isDrawing ? CARMINE : IVORY;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawPresetEpicycles(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: PlaygroundState
  ): void {
    if (this.presetEpicycles.length === 0) return;

    const scale = Math.min(w, h);
    let x = w * 0.5;
    let y = h * 0.5;
    const harmonicLimit = Math.min(state.epicycleHarmonics, this.presetEpicycles.length);

    ctx.save();
    for (let i = 0; i < harmonicLimit; i++) {
      const term = this.presetEpicycles[i];
      const prevX = x;
      const prevY = y;
      const r = term.amp * scale;
      const angle = term.freq * this.presetTime + term.phase;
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

    this.presetTrace.unshift({ x, y });
    if (this.presetTrace.length > 260) this.presetTrace.pop();

    if (this.presetTrace.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < this.presetTrace.length; i++) {
        const p = this.presetTrace[i];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = CARMINE;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const dt = (Math.PI * 2) / Math.max(96, this.presetEpicycles.length * 1.4);
    this.presetTime += dt;
    if (this.presetTime >= Math.PI * 2) this.presetTime = 0;
  }

  private drawBlinkPulses(ctx: CanvasRenderingContext2D, vp: VideoViewport, nowMs: number): void {
    const duration = 1100;
    this.blinkPulses = this.blinkPulses.filter((p) => nowMs - p.bornAt < duration);

    ctx.save();
    for (const pulse of this.blinkPulses) {
      const t = (nowMs - pulse.bornAt) / duration;
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = ease * pulse.maxRadius * Math.min(vp.drawW, vp.drawH);
      const alpha = (1 - t) * 0.8;

      const cx = vp.dx + pulse.x * vp.drawW;
      const cy = vp.dy + pulse.y * vp.drawH;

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
    vp: VideoViewport,
    frame: TelemetryFrame,
    state: PlaygroundState
  ): void {
    const primaryHand = frame.hands[0];
    const tSec = frame.timestamp * 0.001;

    let a = 3;
    let b = 2;
    let delta = tSec * 0.65 + state.blinkPhaseStep * (Math.PI / 4);
    let cx = w * 0.5;
    let cy = h * 0.5;
    let radius = Math.min(w, h) * 0.28;

    if (primaryHand) {
      const pinchNorm = Math.min(1, Math.max(0, (primaryHand.pinchDistance - 0.03) / 0.28));
      a = Math.max(1, Math.min(7, Math.round(1 + pinchNorm * 6)));
      b = Math.max(1, Math.min(6, Math.round(1 + (1 - primaryHand.palmCenter.y) * 5)));
      delta = primaryHand.palmCenter.x * Math.PI * 2 + state.blinkPhaseStep * (Math.PI / 4);
      cx = vp.dx + primaryHand.palmCenter.x * vp.drawW;
      cy = vp.dy + primaryHand.palmCenter.y * vp.drawH;
      radius = Math.min(w, h) * (0.18 + pinchNorm * 0.16);
    }

    this.liveLissajous = { a, b, delta };
    const pts = sampleLissajous({ a, b, delta, scale: radius }, 420);

    ctx.save();
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.14)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.beginPath();
    ctx.moveTo(cx - radius - 10, cy); ctx.lineTo(cx + radius + 10, cy);
    ctx.moveTo(cx, cy - radius - 10); ctx.lineTo(cx, cy + radius + 10);
    ctx.stroke();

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

    const beadT = (tSec * 1.4) % (Math.PI * 2);
    const bx = cx + Math.sin(a * beadT + delta) * radius;
    const by = cy + Math.sin(b * beadT) * radius;
    ctx.fillStyle = CARMINE;
    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fill();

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
    vp: VideoViewport,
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
      const pinchNorm = Math.min(1, Math.max(0, (primaryHand.pinchDistance - 0.03) / 0.28));
      n = Math.max(2, Math.min(9, Math.round(2 + pinchNorm * 7)));
      d = Math.max(1, Math.min(7, Math.round(1 + (1 - primaryHand.palmCenter.y) * 6)));
      cx = vp.dx + primaryHand.palmCenter.x * vp.drawW;
      cy = vp.dy + primaryHand.palmCenter.y * vp.drawH;
      radius = Math.min(w, h) * (0.18 + pinchNorm * 0.16);
      rotation = primaryHand.palmCenter.x * Math.PI + tSec * 0.2;
    }

    this.liveRose = { n, d };
    const pts = sampleRose({ n, d, rotation, scale: radius }, 480);

    ctx.save();
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.12)';
    ctx.lineWidth = 0.75;
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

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
}

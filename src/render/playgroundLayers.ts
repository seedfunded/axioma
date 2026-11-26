import type { BlinkPulse, PlaygroundState, TelemetryFrame, Vec2, VideoViewport } from '../types';
import {
  buildPresetCurve,
  computeComplexDFT,
  resampleWithCenter,
  type EpicycleTerm,
} from '../math/fourier';
import { sampleLissajous, sampleRose } from '../math/parametric';
import { AirSketchEngine } from '../vision/airSketchEngine';

const IVORY = '#EFECE4';
const CARMINE = '#D94E2A';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';
const HALO = 'rgba(12, 13, 14, 0.76)';

interface SolvedStroke {
  center: Vec2;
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
  dwellMs: number;
}

export class PlaygroundLayerRenderer {
  private readonly airSketch = new AirSketchEngine();

  // Default preset epicycles (used when sketchMode === 'off' && mode === 'epicycles')
  private presetEpicycles: EpicycleTerm[] = [];
  private presetTime = 0;
  private presetTrace: Vec2[] = [];

  // Air-sketch stroke buffers (normalized 0..1 in video space)
  private drawnStrokes: Vec2[][] = [];
  private activeStroke: Vec2[] = [];

  // Solved Fourier epicycles
  private solvedStrokes: SolvedStroke[] = [];
  private singleCompletedTrace: Vec2[] = [];
  private activeSolvedIdx = 0;
  private solvedStep = 0;

  // Live on-camera spatial button dwell state (Multi-Stroke mode: 3.0s hold for Start/Stop)
  private hoveredButtonId: AirButtonRect['id'] | null = null;
  private hoverStartMs = 0;
  private lastTriggerMs = 0;
  private readonly fourierDwellMs = 3000; // Exact 3-second hold for Start/Stop Fourier
  private readonly clearDwellMs = 1500;
  private readonly cooldownMs = 1200;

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
    this.singleCompletedTrace = [];
    this.activeSolvedIdx = 0;
    this.solvedStep = 0;
    this.hoveredButtonId = null;
    this.airSketch.reset();
  }

  public toggleFourierPlayback(state: PlaygroundState): void {
    if (state.sketchPlaying) {
      state.sketchPlaying = false;
      return;
    }
    this.solveDrawnStrokes(state);
  }

  private solveDrawnStrokes(state: PlaygroundState): void {
    const valid = this.drawnStrokes.filter((s) => s.length >= 5);
    if (valid.length === 0) {
      state.sketchPlaying = false;
      return;
    }

    this.solvedStrokes = [];
    this.singleCompletedTrace = [];
    for (const raw of valid) {
      const smoothed = this.airSketch.smoothStrokeForFourier(raw, 2);
      const sampleCount = Math.max(64, Math.min(128, Math.round(smoothed.length * 1.1)));
      const res = resampleWithCenter(smoothed, sampleCount);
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

    if (state.sketchMode !== 'off') {
      this.renderFourierSketchMode(ctx, w, h, vp, frame, state);
      return;
    }

    if (state.mode === 'lissajous') {
      this.drawLissajous(ctx, w, h, vp, frame, state);
    } else if (state.mode === 'rose') {
      this.drawRose(ctx, w, h, vp, frame, state);
    } else {
      this.drawPresetEpicycles(ctx, w, h, state);
    }
  }

  /**
   * Powered by AirSketchEngine:
   * - Single Stroke: zero on-camera buttons; auto-starts Fourier on pinch release and auto-stops after 1 full pass.
   * - Multi Stroke: live on-camera START/STOP FOURIER (3.0s finger hold) + CLEAR STROKES (1.5s hold).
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
    const isMulti = state.sketchMode === 'multi';
    const primaryHand = frame.hands[0];

    // Spatial on-camera buttons ONLY in Multi-Stroke mode (redundant in Single-Stroke)
    const buttons: AirButtonRect[] = [];
    if (isMulti) {
      const btnW = 182;
      const btnH = 48;
      const btnX = w - btnW - 26;
      buttons.push(
        {
          id: 'toggle-fourier',
          x: btnX,
          y: 54,
          w: btnW,
          h: btnH,
          label: state.sketchPlaying ? '■ STOP FOURIER' : '▶ START FOURIER',
          dwellMs: this.fourierDwellMs,
        },
        {
          id: 'clear-sketch',
          x: btnX,
          y: 54 + btnH + 12,
          w: btnW,
          h: btnH - 6,
          label: '✕ CLEAR STROKES',
          dwellMs: this.clearDwellMs,
        }
      );
    }

    // Preliminary button hit-test using raw index tip so hovering a button cleanly suppresses pinching
    const rawIndexScreen = primaryHand
      ? {
          x: vp.dx + primaryHand.indexTip.x * vp.drawW,
          y: vp.dy + primaryHand.indexTip.y * vp.drawH,
        }
      : null;

    let hitBtn: AirButtonRect | undefined;
    if (isMulti && rawIndexScreen) {
      hitBtn = buttons.find(
        (b) =>
          rawIndexScreen.x >= b.x &&
          rawIndexScreen.x <= b.x + b.w &&
          rawIndexScreen.y >= b.y &&
          rawIndexScreen.y <= b.y + b.h
      );
    }

    const overAnyButton = !!hitBtn;
    const suppressPinch = overAnyButton || (isMulti && state.sketchPlaying);

    // Run dedicated AirSketchEngine (palm-normalized pinch + One-Euro filter + hysteresis + dropout grace)
    const pen = this.airSketch.update(primaryHand, nowMs, frame.videoAspect, suppressPinch);
    const fingerPt = pen.cursor
      ? {
          x: vp.dx + pen.cursor.x * vp.drawW,
          y: vp.dy + pen.cursor.y * vp.drawH,
        }
      : null;

    // 1. Multi-Stroke 3-Second Spatial Button Dwell Logic
    let dwellProgress = 0;
    let dwellRemainingSec = 0;

    if (isMulti && hitBtn) {
      const canTrigger =
        hitBtn.id !== 'toggle-fourier' || state.sketchPlaying || this.drawnStrokes.length > 0;

      if (canTrigger) {
        if (this.hoveredButtonId !== hitBtn.id) {
          this.hoveredButtonId = hitBtn.id;
          this.hoverStartMs = nowMs;
        }
        const elapsed = nowMs - this.hoverStartMs;
        dwellProgress = Math.min(1, elapsed / hitBtn.dwellMs);
        dwellRemainingSec = Math.max(0, (hitBtn.dwellMs - elapsed) / 1000);

        if (elapsed >= hitBtn.dwellMs && nowMs - this.lastTriggerMs > this.cooldownMs) {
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

    // 2. Butter-Smooth Air-Drawing State Machine
    state.isDrawingStroke = pen.isPinching && !suppressPinch;

    if (pen.strokeJustStarted && !suppressPinch) {
      if (!isMulti) {
        // Single-Stroke: starting a new pinch clears any previous drawing/playback automatically
        this.drawnStrokes = [];
        this.solvedStrokes = [];
        this.singleCompletedTrace = [];
        state.sketchPlaying = false;
      }
      this.activeStroke = [];
    }

    if (pen.isPinching && pen.cursor && !suppressPinch) {
      this.airSketch.appendStrokePoint(this.activeStroke, pen.cursor);
    }

    if (pen.strokeJustEnded) {
      if (this.activeStroke.length >= 5) {
        this.drawnStrokes.push(this.activeStroke);
        this.activeStroke = [];
        state.sketchStrokeCount = this.drawnStrokes.length;

        // Single-Stroke: auto-start Fourier immediately upon releasing the stroke!
        if (!isMulti) {
          this.solveDrawnStrokes(state);
        }
      } else {
        this.activeStroke = [];
      }
    }

    // 3. Render Canvas Content
    if (state.sketchPlaying && this.solvedStrokes.length > 0) {
      this.drawSolvedMultiStrokeFourier(ctx, vp, state);
    } else if (!isMulti && this.singleCompletedTrace.length > 1) {
      this.drawCompletedSingleTrace(ctx);
    } else {
      this.drawRecordedStrokes(ctx, vp);
    }

    // 4. Render Live On-Camera Spatial Buttons (Multi-Stroke ONLY)
    if (isMulti) {
      this.drawSpatialButtons(ctx, buttons, state, dwellProgress, dwellRemainingSec);
    }

    // 5. Render Precision Pinch-Gauge Fingertip Cursor
    if (fingerPt) {
      this.drawFingertipCursor(
        ctx,
        fingerPt,
        pen.pinchRatio,
        state.isDrawingStroke,
        overAnyButton,
        dwellProgress
      );
    }

    // 6. Clean Status Bar at Bottom-Left
    ctx.save();
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    let statusText: string;
    if (!isMulti) {
      statusText = state.isDrawingStroke
        ? '● DRAWING SINGLE STROKE — RELEASE PINCH TO AUTO-RUN FOURIER'
        : state.sketchPlaying
          ? 'FOURIER RECONSTRUCTION RUNNING — AUTO-STOPS ON COMPLETION'
          : this.singleCompletedTrace.length > 1
            ? 'FOURIER COMPLETE — PINCH ANYWHERE TO DRAW A NEW SHAPE'
            : 'SINGLE-STROKE READY — PINCH THUMB & INDEX TO DRAW IN AIR';
    } else {
      statusText = state.sketchPlaying
        ? `MULTI-STROKE FOURIER (${this.solvedStrokes.length} STROKES) — HOLD FINGER 3s ON STOP`
        : state.isDrawingStroke
          ? `● DRAWING STROKE ${this.drawnStrokes.length + 1} — RELEASE TO SAVE STROKE`
          : `MULTI-STROKE (${this.drawnStrokes.length} SAVED) — PINCH TO DRAW · HOLD 3s ON START FOURIER`;
    }

    const tw = ctx.measureText(statusText).width;
    ctx.fillStyle = 'rgba(12, 13, 14, 0.80)';
    ctx.fillRect(20, h - 38, tw + 18, 22);
    ctx.strokeStyle = state.isDrawingStroke ? CARMINE : 'rgba(200, 162, 90, 0.5)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(20, h - 38, tw + 18, 22);
    ctx.fillStyle = state.isDrawingStroke ? CARMINE : OCHRE;
    ctx.fillText(statusText, 29, h - 23);
    ctx.restore();
  }

  private drawRecordedStrokes(ctx: CanvasRenderingContext2D, vp: VideoViewport): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let s = 0; s < this.drawnStrokes.length; s++) {
      this.airSketch.drawSmoothStroke(
        ctx,
        this.drawnStrokes[s],
        vp,
        s % 2 === 0 ? IVORY : OCHRE,
        2.2,
        HALO
      );
    }

    if (this.activeStroke.length > 1) {
      this.airSketch.drawSmoothStroke(ctx, this.activeStroke, vp, CARMINE, 2.6, HALO);
    }
    ctx.restore();
  }

  private drawCompletedSingleTrace(ctx: CanvasRenderingContext2D): void {
    const pts = this.singleCompletedTrace;
    if (pts.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const buildPath = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) * 0.5;
        const midY = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    };

    buildPath();
    ctx.strokeStyle = HALO;
    ctx.lineWidth = 4.6;
    ctx.stroke();

    buildPath();
    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 2.3;
    ctx.stroke();
    ctx.restore();
  }

  private drawSolvedMultiStrokeFourier(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    state: PlaygroundState
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Faint smooth ghost of original strokes
    for (const stroke of this.drawnStrokes) {
      this.airSketch.drawSmoothStroke(
        ctx,
        stroke,
        vp,
        'rgba(239, 236, 228, 0.14)',
        1.0,
        'rgba(0, 0, 0, 0)'
      );
    }

    // Smooth Bezier traces for completed & in-progress strokes
    for (let s = 0; s < this.solvedStrokes.length; s++) {
      const st = this.solvedStrokes[s];
      if (st.trace.length < 2) continue;

      const buildTrace = () => {
        ctx.beginPath();
        ctx.moveTo(st.trace[0].x, st.trace[0].y);
        for (let i = 1; i < st.trace.length - 1; i++) {
          const midX = (st.trace[i].x + st.trace[i + 1].x) * 0.5;
          const midY = (st.trace[i].y + st.trace[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(st.trace[i].x, st.trace[i].y, midX, midY);
        }
        ctx.lineTo(st.trace[st.trace.length - 1].x, st.trace[st.trace.length - 1].y);
      };

      buildTrace();
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 4.2;
      ctx.stroke();

      buildTrace();
      ctx.strokeStyle = s % 2 === 0 ? IVORY : CELADON;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Active rotating epicycle chain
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

          ctx.strokeStyle = 'rgba(200, 162, 90, 0.65)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
      }

      current.trace.push({ x, y });

      ctx.fillStyle = CARMINE;
      ctx.beginPath();
      ctx.arc(x, y, 4.4, 0, Math.PI * 2);
      ctx.fill();

      this.solvedStep += 1;
      if (this.solvedStep >= N) {
        if (state.sketchMode === 'single') {
          // Single-Stroke: automatically end after completing the full drawing!
          this.singleCompletedTrace = current.trace.slice();
          this.solvedStep = 0;
          state.sketchPlaying = false;
        } else {
          // Multi-Stroke: proceed to next stroke, then loop smoothly until stopped
          this.solvedStep = 0;
          this.activeSolvedIdx += 1;
          if (this.activeSolvedIdx >= this.solvedStrokes.length) {
            this.activeSolvedIdx = 0;
            for (const st of this.solvedStrokes) st.trace = [];
          }
        }
      }
    }

    ctx.restore();
  }

  private drawSpatialButtons(
    ctx: CanvasRenderingContext2D,
    buttons: AirButtonRect[],
    state: PlaygroundState,
    dwellProgress: number,
    dwellRemainingSec: number
  ): void {
    ctx.save();
    for (const btn of buttons) {
      const isHovered = this.hoveredButtonId === btn.id;
      const isPrimary = btn.id === 'toggle-fourier';
      const isActive = isPrimary && state.sketchPlaying;
      const disabled = isPrimary && !state.sketchPlaying && this.drawnStrokes.length === 0;

      ctx.fillStyle = isActive
        ? 'rgba(217, 78, 42, 0.28)'
        : isHovered
          ? 'rgba(200, 162, 90, 0.20)'
          : 'rgba(12, 13, 14, 0.80)';
      ctx.fillRect(btn.x, btn.y, btn.w, btn.h);

      // Smooth 3-second dwell fill bar
      if (isHovered && dwellProgress > 0 && !disabled) {
        ctx.fillStyle = isActive ? 'rgba(217, 78, 42, 0.62)' : 'rgba(200, 162, 90, 0.50)';
        ctx.fillRect(btn.x, btn.y, btn.w * dwellProgress, btn.h);
      }

      ctx.strokeStyle = disabled
        ? 'rgba(239, 236, 228, 0.18)'
        : isActive
          ? CARMINE
          : isHovered
            ? OCHRE
            : 'rgba(239, 236, 228, 0.48)';
      ctx.lineWidth = isHovered || isActive ? 1.5 : 0.9;
      ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = disabled ? 'rgba(239, 236, 228, 0.35)' : IVORY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const displayLabel =
        isHovered && !disabled && dwellProgress > 0
          ? `${btn.label} · ${dwellRemainingSec.toFixed(1)}s`
          : btn.label;
      ctx.fillText(displayLabel, btn.x + btn.w * 0.5, btn.y + btn.h * 0.5);
    }
    ctx.restore();
  }

  private drawFingertipCursor(
    ctx: CanvasRenderingContext2D,
    pt: Vec2,
    pinchRatio: number,
    isDrawing: boolean,
    isHoveringBtn: boolean,
    dwellProgress: number
  ): void {
    ctx.save();
    // Dynamic pinch-gap ring: tightens smoothly as thumb approaches index finger
    const pinchCloseness = Math.max(0, Math.min(1, 1 - (pinchRatio - 0.35) / 0.65));
    const r = isDrawing ? 6.5 : isHoveringBtn ? 15 : 15 - pinchCloseness * 7.5;

    ctx.strokeStyle = HALO;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isDrawing
      ? CARMINE
      : isHoveringBtn
        ? OCHRE
        : pinchCloseness > 0.65
          ? OCHRE
          : IVORY;
    ctx.lineWidth = 1.35;
    ctx.stroke();

    if (isHoveringBtn && dwellProgress > 0) {
      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(
        pt.x,
        pt.y,
        r + 5,
        -Math.PI / 2,
        -Math.PI / 2 + dwellProgress * Math.PI * 2
      );
      ctx.stroke();
    }

    ctx.fillStyle = isDrawing ? CARMINE : IVORY;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isDrawing ? 3.2 : 2.2, 0, Math.PI * 2);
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

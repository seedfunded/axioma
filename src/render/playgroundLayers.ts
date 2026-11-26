import type { BlinkPulse, PlaygroundState, TelemetryFrame, Vec2, VideoViewport } from '../types';
import {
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
const HALO = 'rgba(12, 13, 14, 0.78)';

interface ColoredStroke {
  points: Vec2[];
  color: string;
}

interface SolvedStroke {
  center: Vec2;
  terms: EpicycleTerm[];
  trace: Vec2[];
  color: string;
}

interface LivingMedallion {
  id: 'toggle-fourier' | 'toggle-eraser' | 'clear-sketch';
  cx: number;
  cy: number;
  r: number;
  label: string;
  dwellMs: number;
}

export class PlaygroundLayerRenderer {
  private readonly airSketch = new AirSketchEngine();

  // Air-sketch stroke buffers (each stroke preserves its chosen pencil color)
  private drawnStrokes: ColoredStroke[] = [];
  private activeStroke: Vec2[] = [];

  // Solved Fourier epicycles
  private solvedStrokes: SolvedStroke[] = [];
  private singleCompletedTrace: { points: Vec2[]; color: string } | null = null;
  private activeSolvedIdx = 0;
  private solvedStep = 0;

  // Living on-camera spatial medallion state (Multi-Stroke mode: 0.5s hold for Start/Stop & Eraser)
  private hoveredId: LivingMedallion['id'] | null = null;
  private hoverStartMs = 0;
  private lastTriggerMs = 0;
  private hoverScales: Record<LivingMedallion['id'], number> = {
    'toggle-fourier': 1,
    'toggle-eraser': 1,
    'clear-sketch': 1,
  };
  private readonly fourierDwellMs = 500; // Exact 0.5-second hold
  private readonly eraserDwellMs = 500;
  private readonly clearDwellMs = 800;
  private readonly cooldownMs = 900;

  private blinkPulses: BlinkPulse[] = [];

  public liveLissajous = { a: 3, b: 2, delta: Math.PI / 2 };
  public liveRose = { n: 5, d: 3 };

  public clearEpicycles(): void {
    this.drawnStrokes = [];
    this.activeStroke = [];
    this.solvedStrokes = [];
    this.singleCompletedTrace = null;
    this.activeSolvedIdx = 0;
    this.solvedStep = 0;
    this.hoveredId = null;
    this.airSketch.reset();
  }

  public toggleFourierPlayback(state: PlaygroundState): void {
    if (state.sketchPlaying) {
      state.sketchPlaying = false;
      return;
    }
    state.eraserActive = false;
    this.solveDrawnStrokes(state);
  }

  private solveDrawnStrokes(state: PlaygroundState): void {
    const valid = this.drawnStrokes.filter((s) => s.points.length >= 5);
    if (valid.length === 0) {
      state.sketchPlaying = false;
      return;
    }

    this.solvedStrokes = [];
    this.singleCompletedTrace = null;
    for (const raw of valid) {
      const smoothed = this.airSketch.smoothStrokeForFourier(raw.points, 2);
      const sampleCount = Math.max(64, Math.min(128, Math.round(smoothed.length * 1.1)));
      const res = resampleWithCenter(smoothed, sampleCount);
      if (!res) continue;
      const terms = computeComplexDFT(res.centered);
      this.solvedStrokes.push({
        center: res.center,
        terms,
        trace: [],
        color: raw.color,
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

    if (state.mode === 'rose') {
      this.drawRose(ctx, w, h, vp, frame, state);
    } else {
      this.drawLissajous(ctx, w, h, vp, frame, state);
    }
  }

  /**
   * Angle-invariant Air-Writing + Living Kinetic Medallion Controls:
   * - Single Stroke: clean viewport, auto-runs Fourier on pen lift, auto-ends after 1 pass.
   * - Multi Stroke: 3 living kinetic astrolabe medallions on camera (START/STOP 0.5s, ERASER 0.5s, CLEAR 0.8s).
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

    // Define Living Kinetic Medallions (Multi-Stroke ONLY)
    const medallions: LivingMedallion[] = [];
    if (isMulti) {
      const cx = w - 62;
      const r = 32;
      medallions.push(
        {
          id: 'toggle-fourier',
          cx,
          cy: 84,
          r,
          label: state.sketchPlaying ? 'STOP' : 'START',
          dwellMs: this.fourierDwellMs,
        },
        {
          id: 'toggle-eraser',
          cx,
          cy: 184,
          r,
          label: state.eraserActive ? 'ERASE ON' : 'ERASER',
          dwellMs: this.eraserDwellMs,
        },
        {
          id: 'clear-sketch',
          cx,
          cy: 284,
          r,
          label: 'CLEAR',
          dwellMs: this.clearDwellMs,
        }
      );
    }

    // Preliminary circular hit-test using raw index tip so touching a medallion never draws ink
    const rawIndexScreen = primaryHand
      ? {
          x: vp.dx + primaryHand.indexTip.x * vp.drawW,
          y: vp.dy + primaryHand.indexTip.y * vp.drawH,
        }
      : null;

    let hitMedallion: LivingMedallion | undefined;
    if (isMulti && rawIndexScreen) {
      hitMedallion = medallions.find(
        (m) => Math.hypot(rawIndexScreen.x - m.cx, rawIndexScreen.y - m.cy) <= m.r + 12
      );
    }

    const overAnyButton = !!hitMedallion;
    const suppressDraw = overAnyButton || (isMulti && state.sketchPlaying);

    const pen = this.airSketch.update(primaryHand, nowMs, frame.videoAspect, suppressDraw);
    const fingerPt = pen.cursor
      ? {
          x: vp.dx + pen.cursor.x * vp.drawW,
          y: vp.dy + pen.cursor.y * vp.drawH,
        }
      : null;

    // 1. Living Medallion Dwell Trigger (0.5s for Start/Stop & Eraser, 0.8s for Clear)
    let dwellProgress = 0;

    if (isMulti && hitMedallion) {
      const canTrigger =
        hitMedallion.id !== 'toggle-fourier' ||
        state.sketchPlaying ||
        this.drawnStrokes.length > 0;

      if (canTrigger) {
        if (this.hoveredId !== hitMedallion.id) {
          this.hoveredId = hitMedallion.id;
          this.hoverStartMs = nowMs;
        }
        const elapsed = nowMs - this.hoverStartMs;
        dwellProgress = Math.min(1, elapsed / hitMedallion.dwellMs);

        if (elapsed >= hitMedallion.dwellMs && nowMs - this.lastTriggerMs > this.cooldownMs) {
          this.lastTriggerMs = nowMs;
          this.hoverStartMs = nowMs;
          if (hitMedallion.id === 'toggle-fourier') {
            this.toggleFourierPlayback(state);
          } else if (hitMedallion.id === 'toggle-eraser') {
            state.eraserActive = !state.eraserActive;
            if (state.eraserActive) state.sketchPlaying = false;
          } else if (hitMedallion.id === 'clear-sketch') {
            this.clearEpicycles();
            state.sketchPlaying = false;
            state.eraserActive = false;
          }
        }
      } else {
        this.hoveredId = null;
      }
    } else {
      this.hoveredId = null;
    }

    // 2. Multi-Stroke Eraser OR Air-Writing State Machine
    const isErasing = isMulti && state.eraserActive && !overAnyButton && !state.sketchPlaying;

    if (isErasing && fingerPt) {
      state.isDrawingStroke = false;
      this.activeStroke = [];
      // Real-life partial eraser: removes ONLY the portion under the fingertip ring and splits cleanly
      if (pen.isDrawing) {
        this.erasePortionAt(fingerPt, 22, vp);
        state.sketchStrokeCount = this.drawnStrokes.length;
      }
    } else {
      state.isDrawingStroke = pen.isDrawing && !suppressDraw;

      if (pen.strokeJustStarted && !suppressDraw) {
        if (!isMulti) {
          this.drawnStrokes = [];
          this.solvedStrokes = [];
          this.singleCompletedTrace = null;
          state.sketchPlaying = false;
        }
        this.activeStroke = [];
      }

      if (pen.isDrawing && pen.cursor && !suppressDraw) {
        this.airSketch.appendStrokePoint(this.activeStroke, pen.cursor);
      }

      if (pen.strokeJustEnded) {
        if (this.activeStroke.length >= 5) {
          this.drawnStrokes.push({
            points: this.activeStroke,
            color: state.sketchColor,
          });
          this.activeStroke = [];
          state.sketchStrokeCount = this.drawnStrokes.length;

          if (!isMulti) {
            this.solveDrawnStrokes(state);
          }
        } else {
          this.activeStroke = [];
        }
      }
    }

    // 3. Render Canvas Content
    if (state.sketchPlaying && this.solvedStrokes.length > 0) {
      this.drawSolvedMultiStrokeFourier(ctx, vp, state);
    } else if (!isMulti && this.singleCompletedTrace && this.singleCompletedTrace.points.length > 1) {
      this.drawCompletedSingleTrace(ctx);
    } else {
      this.drawRecordedStrokes(ctx, vp, state.sketchColor);
    }

    // 4. Render Living Kinetic Astrolabe Medallions (Multi-Stroke ONLY)
    if (isMulti) {
      this.drawLivingMedallions(ctx, medallions, state, nowMs, dwellProgress);
    }

    // 5. Render Precision Fingertip Cursor (Air-Pen or Real-Life Eraser Aperture)
    if (fingerPt) {
      this.drawFingertipCursor(
        ctx,
        fingerPt,
        state.sketchColor,
        state.isDrawingStroke,
        isErasing,
        pen.isDrawing,
        overAnyButton,
        dwellProgress
      );
    }

    // 6. Clean Status Strip at Bottom-Left
    ctx.save();
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    let statusText: string;
    if (!isMulti) {
      statusText = state.isDrawingStroke
        ? '● AIR-WRITING — OPEN HAND (2+ FINGERS) TO AUTO-RUN FOURIER'
        : state.sketchPlaying
          ? 'FOURIER RECONSTRUCTION RUNNING — AUTO-STOPS ON COMPLETION'
          : this.singleCompletedTrace
            ? 'FOURIER COMPLETE — POINT 1 FINGER TO WRITE A NEW SHAPE'
            : 'SINGLE-STROKE READY — POINT 1 FINGER (OR PINCH) TO WRITE';
    } else if (state.eraserActive) {
      statusText = `ERASER ACTIVE (${this.drawnStrokes.length} STROKES) — POINT 1 FINGER TO ERASE ONLY TOUCHED PORTIONS`;
    } else {
      statusText = state.sketchPlaying
        ? `MULTI-STROKE FOURIER (${this.solvedStrokes.length} STROKES) — HOLD 0.5s ON STOP`
        : state.isDrawingStroke
          ? `● WRITING STROKE ${this.drawnStrokes.length + 1} — OPEN HAND TO LIFT PEN`
          : `MULTI-STROKE (${this.drawnStrokes.length} SAVED) — POINT TO WRITE · HOLD 0.5s ON START`;
    }

    const tw = ctx.measureText(statusText).width;
    ctx.fillStyle = 'rgba(12, 13, 14, 0.80)';
    ctx.fillRect(20, h - 38, tw + 18, 22);
    ctx.strokeStyle = state.eraserActive
      ? CARMINE
      : state.isDrawingStroke
        ? state.sketchColor
        : 'rgba(200, 162, 90, 0.5)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(20, h - 38, tw + 18, 22);
    ctx.fillStyle = state.eraserActive
      ? CARMINE
      : state.isDrawingStroke
        ? state.sketchColor
        : OCHRE;
    ctx.fillText(statusText, 29, h - 23);
    ctx.restore();
  }

  /**
   * Real-life partial stroke eraser:
   * Subdivides long segments for pixel-accurate edges, deletes only points inside
   * the fingertip eraser circle, and splits surviving portions into clean independent strokes.
   */
  private erasePortionAt(fingerPt: Vec2, radiusPx: number, vp: VideoViewport): void {
    const nextStrokes: ColoredStroke[] = [];
    const maxStepPx = 5.5;

    for (const stroke of this.drawnStrokes) {
      if (stroke.points.length < 2) continue;

      const dense: Vec2[] = [stroke.points[0]];
      for (let i = 1; i < stroke.points.length; i++) {
        const prev = stroke.points[i - 1];
        const curr = stroke.points[i];
        const segPx = Math.hypot((curr.x - prev.x) * vp.drawW, (curr.y - prev.y) * vp.drawH);
        if (segPx > maxStepPx) {
          const steps = Math.ceil(segPx / maxStepPx);
          for (let s = 1; s < steps; s++) {
            const t = s / steps;
            dense.push({
              x: prev.x + (curr.x - prev.x) * t,
              y: prev.y + (curr.y - prev.y) * t,
            });
          }
        }
        dense.push(curr);
      }

      let currentRun: Vec2[] = [];
      for (const pt of dense) {
        const sx = vp.dx + pt.x * vp.drawW;
        const sy = vp.dy + pt.y * vp.drawH;
        const insideEraser = Math.hypot(sx - fingerPt.x, sy - fingerPt.y) <= radiusPx;

        if (!insideEraser) {
          currentRun.push(pt);
        } else {
          if (currentRun.length >= 3) {
            nextStrokes.push({ points: currentRun, color: stroke.color });
          }
          currentRun = [];
        }
      }
      if (currentRun.length >= 3) {
        nextStrokes.push({ points: currentRun, color: stroke.color });
      }
    }

    this.drawnStrokes = nextStrokes;
  }

  private drawRecordedStrokes(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    activeColor: string
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of this.drawnStrokes) {
      this.airSketch.drawSmoothStroke(ctx, stroke.points, vp, stroke.color, 2.4, HALO);
    }

    if (this.activeStroke.length > 1) {
      this.airSketch.drawSmoothStroke(ctx, this.activeStroke, vp, activeColor, 2.7, HALO);
    }
    ctx.restore();
  }

  private drawCompletedSingleTrace(ctx: CanvasRenderingContext2D): void {
    if (!this.singleCompletedTrace) return;
    const { points: pts, color } = this.singleCompletedTrace;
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
    ctx.lineWidth = 4.8;
    ctx.stroke();

    buildPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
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

    for (const stroke of this.drawnStrokes) {
      this.airSketch.drawSmoothStroke(
        ctx,
        stroke.points,
        vp,
        'rgba(239, 236, 228, 0.14)',
        1.0,
        'rgba(0, 0, 0, 0)'
      );
    }

    for (const st of this.solvedStrokes) {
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
      ctx.lineWidth = 4.4;
      ctx.stroke();

      buildTrace();
      ctx.strokeStyle = st.color;
      ctx.lineWidth = 2.3;
      ctx.stroke();
    }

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

      ctx.fillStyle = current.color;
      ctx.beginPath();
      ctx.arc(x, y, 4.4, 0, Math.PI * 2);
      ctx.fill();

      this.solvedStep += 1;
      if (this.solvedStep >= N) {
        if (state.sketchMode === 'single') {
          this.singleCompletedTrace = {
            points: current.trace.slice(),
            color: current.color,
          };
          this.solvedStep = 0;
          state.sketchPlaying = false;
        } else {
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

  /**
   * Living Kinetic Astrolabe Medallions — bespoke editorial horology / mathematical art.
   * Each control is an alive geometric mechanism (epicycle seal, iris aperture, escapement dial)
   * with smooth hover expansion and a sweeping vernier lock arc. Zero AI slop or neon blur.
   */
  private drawLivingMedallions(
    ctx: CanvasRenderingContext2D,
    medallions: LivingMedallion[],
    state: PlaygroundState,
    nowMs: number,
    dwellProgress: number
  ): void {
    const t = nowMs * 0.001;

    ctx.save();
    for (const m of medallions) {
      const isHovered = this.hoveredId === m.id;
      const disabled =
        m.id === 'toggle-fourier' && !state.sketchPlaying && this.drawnStrokes.length === 0;
      const isActive =
        (m.id === 'toggle-fourier' && state.sketchPlaying) ||
        (m.id === 'toggle-eraser' && state.eraserActive);

      // Smooth spring-damped scale on finger hover
      const targetScale = isHovered && !disabled ? 1.1 : 1.0;
      this.hoverScales[m.id] += (targetScale - this.hoverScales[m.id]) * 0.2;
      const scale = this.hoverScales[m.id];
      const R = m.r * scale;

      ctx.save();
      ctx.translate(m.cx, m.cy);

      // 1. Smoked obsidian drafting disc
      ctx.fillStyle = isActive
        ? 'rgba(217, 78, 42, 0.16)'
        : 'rgba(12, 13, 14, 0.80)';
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();

      // 2. Outer astronomical degree bezel with 12 breathing hairline ticks
      const tickCount = 12;
      const bezelSpin = isActive ? t * 0.45 : t * 0.12;
      ctx.strokeStyle = disabled
        ? 'rgba(239, 236, 228, 0.14)'
        : isActive
          ? 'rgba(217, 78, 42, 0.72)'
          : isHovered
            ? OCHRE
            : 'rgba(239, 236, 228, 0.34)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < tickCount; i++) {
        const a = (i / tickCount) * Math.PI * 2 + bezelSpin;
        const inner = R - (i % 3 === 0 ? 4.5 : 2.4);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
        ctx.stroke();
      }

      // 3. Unique Living Kinetic Mechanism Inside Each Medallion
      const accent = disabled
        ? 'rgba(239, 236, 228, 0.26)'
        : isActive
          ? CARMINE
          : isHovered
            ? OCHRE
            : IVORY;

      if (m.id === 'toggle-fourier') {
        // LIVING HARMONIC EPICYCLE SEAL
        const speed = isHovered ? 3.2 : isActive ? 2.1 : 0.9;
        const r1 = R * 0.44;
        const r2 = R * 0.22;
        const a1 = t * speed;
        const a2 = -t * speed * 2.1;

        // Primary harmonic orbit
        ctx.strokeStyle = disabled ? 'rgba(239,236,228,0.16)' : 'rgba(239,236,228,0.38)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(0, 0, r1, 0, Math.PI * 2);
        ctx.stroke();

        const x1 = Math.cos(a1) * r1;
        const y1 = Math.sin(a1) * r1;

        // Secondary orbiting epicycle
        ctx.strokeStyle = isActive ? CARMINE : OCHRE;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(x1, y1, r2, 0, Math.PI * 2);
        ctx.stroke();

        const x2 = x1 + Math.cos(a2) * r2;
        const y2 = y1 + Math.sin(a2) * r2;

        // Harmonic linkage arm
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Center glyph: minimalist Play triangle or rotating Stop square
        if (state.sketchPlaying) {
          ctx.save();
          ctx.rotate(t * 0.6);
          ctx.strokeStyle = CARMINE;
          ctx.lineWidth = 1.3;
          ctx.strokeRect(-5.5, -5.5, 11, 11);
          ctx.restore();
        } else {
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.moveTo(-3.5, -5.5);
          ctx.lineTo(6.5, 0);
          ctx.lineTo(-3.5, 5.5);
          ctx.closePath();
          ctx.fill();
        }

        // Orbiting harmonic bead
        ctx.fillStyle = isActive ? IVORY : CARMINE;
        ctx.beginPath();
        ctx.arc(x2, y2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.id === 'toggle-eraser') {
        // LIVING 6-BLADE DRAFTING APERTURE IRIS
        const blades = 6;
        const breath = state.eraserActive
          ? 0.42 + Math.sin(t * 3.0) * 0.08
          : 0.28 + Math.sin(t * 1.4) * 0.08 + (isHovered ? 0.12 : 0);
        const irisR = R * 0.56;
        const spin = state.eraserActive ? t * 0.9 : t * 0.2;

        ctx.strokeStyle = state.eraserActive ? CARMINE : accent;
        ctx.lineWidth = 0.95;
        for (let i = 0; i < blades; i++) {
          const a = (i / blades) * Math.PI * 2 + spin;
          const aNext = a + Math.PI * 0.55;
          const sx = Math.cos(a) * irisR;
          const sy = Math.sin(a) * irisR;
          const ex = Math.cos(aNext) * (irisR * breath);
          const ey = Math.sin(aNext) * (irisR * breath);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }

        // Inner aperture ring
        ctx.strokeStyle = state.eraserActive ? IVORY : CELADON;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(0, 0, irisR * breath, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // LIVING ESCAPEMENT COMPASS (CLEAR)
        const osc = Math.sin(t * 1.8) * 0.22;
        const arcR = R * (isHovered ? 0.52 - dwellProgress * 0.24 : 0.52);

        ctx.strokeStyle = isHovered ? CARMINE : OCHRE;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(0, 0, arcR, osc, osc + Math.PI * 0.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, arcR, osc + Math.PI, osc + Math.PI * 1.65);
        ctx.stroke();

        // Crisp 4-axis diagonal crosshair
        const arm = R * 0.3;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(-arm, -arm);
        ctx.lineTo(arm, arm);
        ctx.moveTo(arm, -arm);
        ctx.lineTo(-arm, arm);
        ctx.stroke();
      }

      // 4. Sweeping Vernier Dwell Lock Arc (0 -> 360° over 0.5s)
      if (isHovered && !disabled && dwellProgress > 0) {
        ctx.strokeStyle = CARMINE;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, R + 3.5, -Math.PI / 2, -Math.PI / 2 + dwellProgress * Math.PI * 2);
        ctx.stroke();
      }

      // 5. Micro-engraved caption below medallion
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = disabled ? 'rgba(239, 236, 228, 0.30)' : isActive ? CARMINE : IVORY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(m.label, 0, R + 7);

      ctx.restore();
    }
    ctx.restore();
  }

  private drawFingertipCursor(
    ctx: CanvasRenderingContext2D,
    pt: Vec2,
    inkColor: string,
    isDrawing: boolean,
    isErasing: boolean,
    isActivelyErasing: boolean,
    isHoveringBtn: boolean,
    dwellProgress: number
  ): void {
    ctx.save();

    if (isErasing) {
      if (isActivelyErasing) {
        ctx.fillStyle = 'rgba(217, 78, 42, 0.22)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 22, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = HALO;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 22, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = isActivelyErasing ? CARMINE : IVORY;
      ctx.lineWidth = isActivelyErasing ? 1.8 : 1.3;
      ctx.setLineDash(isActivelyErasing ? [] : [5, 4]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isActivelyErasing ? CARMINE : IVORY;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const r = isDrawing ? 6.5 : isHoveringBtn ? 15 : 11.5;

    ctx.strokeStyle = HALO;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isDrawing ? inkColor : isHoveringBtn ? OCHRE : IVORY;
    ctx.lineWidth = 1.5;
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

    ctx.fillStyle = isDrawing ? inkColor : IVORY;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isDrawing ? 3.5 : 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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

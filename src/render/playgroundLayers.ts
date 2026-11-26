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

interface HarmonicRipple {
  x: number;
  y: number;
  bornAt: number;
  durationMs: number;
  maxRadius: number;
  color: string;
}

interface InkMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornAt: number;
  lifeMs: number;
  color: string;
  size: number;
}

interface ChordHandoff {
  from: Vec2;
  to: Vec2;
  bornAt: number;
  durationMs: number;
  color: string;
}

interface EpicycleOutro {
  bornAt: number;
  durationMs: number;
  center: Vec2;
  terms: EpicycleTerm[];
  angle: number;
  harmonicLimit: number;
}

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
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

  // Kinetic Fourier Animation States (Ignition Bloom, Chord Handoff, Calligraphic Motes, Retract Outro)
  private strokeBloomStartMs = 0;
  private ripples: HarmonicRipple[] = [];
  private inkMotes: InkMote[] = [];
  private chordHandoff: ChordHandoff | null = null;
  private singleOutro: EpicycleOutro | null = null;

  // Living on-camera spatial medallion state (Multi-Stroke mode: 0.5s hold for Start/Stop & Eraser)
  private hoveredId: LivingMedallion['id'] | null = null;
  private hoverStartMs = 0;
  private lastTriggerMs = 0;
  private hoverScales: Record<LivingMedallion['id'], number> = {
    'toggle-fourier': 1,
    'toggle-eraser': 1,
    'clear-sketch': 1,
  };
  private readonly fourierDwellMs = 500;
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
    this.ripples = [];
    this.inkMotes = [];
    this.chordHandoff = null;
    this.singleOutro = null;
    this.airSketch.reset();
  }

  public toggleFourierPlayback(state: PlaygroundState): void {
    if (state.sketchPlaying) {
      state.sketchPlaying = false;
      this.chordHandoff = null;
      return;
    }
    state.eraserActive = false;
    this.solveDrawnStrokes(state, performance.now());
  }

  private solveDrawnStrokes(state: PlaygroundState, nowMs: number): void {
    const valid = this.drawnStrokes.filter((s) => s.points.length >= 5);
    if (valid.length === 0) {
      state.sketchPlaying = false;
      return;
    }

    this.solvedStrokes = [];
    this.singleCompletedTrace = null;
    this.singleOutro = null;
    this.chordHandoff = null;
    this.inkMotes = [];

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
      this.strokeBloomStartMs = nowMs;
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

    // 2. Multi-Stroke Real-Life Partial Eraser OR Air-Writing State Machine
    const isErasing = isMulti && state.eraserActive && !overAnyButton && !state.sketchPlaying;

    if (isErasing && fingerPt) {
      state.isDrawingStroke = false;
      this.activeStroke = [];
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
          this.singleOutro = null;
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
            this.solveDrawnStrokes(state, nowMs);
            const first = this.solvedStrokes[0];
            if (first) {
              this.spawnRipple(
                vp.dx + first.center.x * vp.drawW,
                vp.dy + first.center.y * vp.drawH,
                nowMs,
                480,
                52,
                OCHRE
              );
            }
          }
        } else {
          this.activeStroke = [];
        }
      }
    }

    // 3. Render Canvas Content
    if (state.sketchPlaying && this.solvedStrokes.length > 0) {
      this.drawSolvedMultiStrokeFourier(ctx, vp, state, nowMs);
    } else if (!isMulti && this.singleCompletedTrace && this.singleCompletedTrace.points.length > 1) {
      this.drawCompletedSingleTrace(ctx);
      if (this.singleOutro) {
        this.drawRetractingOutro(ctx, vp, nowMs);
      }
    } else {
      this.drawRecordedStrokes(ctx, vp, state.sketchColor);
    }

    // Render ambient harmonic ripples & calligraphic ink motes
    this.drawHarmonicRipples(ctx, nowMs);
    this.drawInkMotes(ctx, nowMs);

    // 4. Render Living Kinetic Astrolabe Medallions (Multi-Stroke ONLY)
    if (isMulti) {
      this.drawLivingMedallions(ctx, medallions, state, nowMs, dwellProgress);
    }

    // 5. Render Precision Fingertip Cursor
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
          ? 'FOURIER HARMONICS UNFOLDING — AUTO-STOPS ON COMPLETION'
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

  private spawnRipple(
    x: number,
    y: number,
    nowMs: number,
    durationMs: number,
    maxRadius: number,
    color: string
  ): void {
    this.ripples.push({ x, y, bornAt: nowMs, durationMs, maxRadius, color });
  }

  private spawnInkMote(x: number, y: number, dx: number, dy: number, nowMs: number, color: string): void {
    if (this.inkMotes.length > 34) return;
    const mag = Math.max(0.5, Math.hypot(dx, dy));
    // Subtle drift perpendicular/trailing along tangent (refined calligraphy dust, never loud sparks)
    const nx = -dy / mag;
    const ny = dx / mag;
    const side = Math.random() > 0.5 ? 1 : -1;
    const drift = (0.35 + Math.random() * 0.55) * side;
    this.inkMotes.push({
      x,
      y,
      vx: nx * drift - (dx / mag) * 0.35,
      vy: ny * drift - (dy / mag) * 0.35,
      bornAt: nowMs,
      lifeMs: 280 + Math.random() * 140,
      color,
      size: 1.1 + Math.random() * 1.1,
    });
  }

  private drawHarmonicRipples(ctx: CanvasRenderingContext2D, nowMs: number): void {
    this.ripples = this.ripples.filter((r) => nowMs - r.bornAt < r.durationMs);
    if (this.ripples.length === 0) return;

    ctx.save();
    for (const r of this.ripples) {
      const p = (nowMs - r.bornAt) / r.durationMs;
      const ease = easeOutCubic(p);
      const radius = 6 + ease * r.maxRadius;
      const alpha = (1 - p) * 0.72;

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Inner golden-ratio echo ring
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius * 0.618, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawInkMotes(ctx: CanvasRenderingContext2D, nowMs: number): void {
    this.inkMotes = this.inkMotes.filter((m) => nowMs - m.bornAt < m.lifeMs);
    if (this.inkMotes.length === 0) return;

    ctx.save();
    for (const m of this.inkMotes) {
      const p = (nowMs - m.bornAt) / m.lifeMs;
      m.x += m.vx;
      m.y += m.vy;
      m.vx *= 0.94;
      m.vy *= 0.94;

      ctx.globalAlpha = (1 - p) * 0.72;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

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

  /**
   * Graceful epicycle retraction outro when Single-Stroke finishes its 1 pass.
   */
  private drawRetractingOutro(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    nowMs: number
  ): void {
    if (!this.singleOutro) return;
    const p = (nowMs - this.singleOutro.bornAt) / this.singleOutro.durationMs;
    if (p >= 1) {
      this.singleOutro = null;
      return;
    }

    const scale = 1 - easeOutCubic(p);
    const alpha = 1 - p;
    this.drawHorologyEpicycleChain(
      ctx,
      vp,
      this.singleOutro.center,
      this.singleOutro.terms,
      this.singleOutro.angle,
      this.singleOutro.harmonicLimit,
      scale,
      alpha,
      nowMs
    );
  }

  /**
   * Watchmaker Horology Epicycle Chain:
   * - Top 3 harmonics render as astrolabe rings with cardinal degree ticks & vernier arcs.
   * - Finer harmonics taper in weight & opacity for crisp editorial hierarchy.
   * - Brass pivot jewels connect every joint along the articulated linkage.
   */
  private drawHorologyEpicycleChain(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    center: Vec2,
    terms: EpicycleTerm[],
    tAngle: number,
    harmonicLimit: number,
    bloomScale: number,
    opacityMul: number,
    nowMs: number
  ): Vec2 {
    let x = vp.dx + center.x * vp.drawW;
    let y = vp.dy + center.y * vp.drawH;
    const tSec = nowMs * 0.001;

    ctx.save();
    // Anchor centroid jewel
    ctx.globalAlpha = 0.78 * opacityMul;
    ctx.strokeStyle = OCHRE;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(x, y, 4.2 * bloomScale, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < harmonicLimit; i++) {
      const term = terms[i];
      const prevX = x;
      const prevY = y;
      const angle = term.freq * tAngle + term.phase;
      const rx = term.amp * vp.drawW * bloomScale;
      const ry = term.amp * vp.drawH * bloomScale;
      x += rx * Math.cos(angle);
      y += ry * Math.sin(angle);

      const rVis = (Math.abs(rx) + Math.abs(ry)) * 0.5;
      if (rVis <= 1.6) continue;

      const isPrimary = i < 3;
      const depthFade = Math.max(0.22, 1 - i / Math.max(8, harmonicLimit * 0.72));

      // Orbit ring
      ctx.globalAlpha = (isPrimary ? 0.34 : 0.2 * depthFade) * opacityMul;
      ctx.strokeStyle = isPrimary ? IVORY : 'rgba(239, 236, 228, 0.85)';
      ctx.lineWidth = isPrimary ? 0.9 : 0.6;
      ctx.beginPath();
      ctx.ellipse(prevX, prevY, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
      ctx.stroke();

      // Horological vernier arc + cardinal degree ticks on the top 3 primary harmonics
      if (isPrimary && rVis > 14) {
        ctx.globalAlpha = 0.56 * opacityMul;
        ctx.strokeStyle = OCHRE;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.ellipse(
          prevX,
          prevY,
          Math.abs(rx),
          Math.abs(ry),
          0,
          angle - 0.38,
          angle + 0.38
        );
        ctx.stroke();

        // 4 subtle cardinal ticks
        ctx.globalAlpha = 0.32 * opacityMul;
        ctx.lineWidth = 0.75;
        for (let k = 0; k < 4; k++) {
          const ta = (k * Math.PI) / 2 + tSec * 0.15 * (i % 2 === 0 ? 1 : -1);
          const cosT = Math.cos(ta);
          const sinT = Math.sin(ta);
          ctx.beginPath();
          ctx.moveTo(prevX + cosT * Math.abs(rx) * 0.91, prevY + sinT * Math.abs(ry) * 0.91);
          ctx.lineTo(prevX + cosT * Math.abs(rx), prevY + sinT * Math.abs(ry));
          ctx.stroke();
        }
      }

      // Articulated brass linkage arm
      ctx.globalAlpha = (isPrimary ? 0.82 : 0.52 * depthFade) * opacityMul;
      ctx.strokeStyle = isPrimary ? OCHRE : IVORY;
      ctx.lineWidth = isPrimary ? 1.15 : 0.75;
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(x, y);
      ctx.stroke();

      // Tiny pivot jewel on primary joints
      if (isPrimary) {
        ctx.globalAlpha = 0.85 * opacityMul;
        ctx.fillStyle = '#0C0D0E';
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = OCHRE;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }

    ctx.restore();
    return { x, y };
  }

  private drawSolvedMultiStrokeFourier(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    state: PlaygroundState,
    nowMs: number
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Delicate dashed drafting-blueprint ghost of original hand strokes
    ctx.save();
    ctx.setLineDash([4, 5]);
    for (const stroke of this.drawnStrokes) {
      this.airSketch.drawSmoothStroke(
        ctx,
        stroke.points,
        vp,
        'rgba(239, 236, 228, 0.15)',
        0.95,
        'rgba(0, 0, 0, 0)'
      );
    }
    ctx.restore();

    // 2. Render reconstructed traces with wet-ink leading sheen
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
      ctx.lineWidth = 4.6;
      ctx.stroke();

      buildTrace();
      ctx.strokeStyle = st.color;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Fresh calligraphic ivory sheen on the leading 14 points of the active stroke
      if (s === this.activeSolvedIdx && st.trace.length > 3) {
        const tailLen = Math.min(14, st.trace.length - 1);
        const startIdx = st.trace.length - 1 - tailLen;
        for (let i = startIdx; i < st.trace.length - 1; i++) {
          const frac = (i - startIdx) / tailLen;
          ctx.strokeStyle = IVORY;
          ctx.globalAlpha = frac * 0.72;
          ctx.lineWidth = 0.8 + frac * 1.1;
          ctx.beginPath();
          ctx.moveTo(st.trace[i].x, st.trace[i].y);
          ctx.lineTo(st.trace[i + 1].x, st.trace[i + 1].y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }

    // 3. Multi-Stroke Harmonic Chord Handoff (gliding phase bead between strokes)
    if (this.chordHandoff) {
      const p = (nowMs - this.chordHandoff.bornAt) / this.chordHandoff.durationMs;
      if (p < 1) {
        const ease = easeOutCubic(p);
        const { from, to } = this.chordHandoff;
        const bx = from.x + (to.x - from.x) * ease;
        const by = from.y + (to.y - from.y) * ease;

        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = `rgba(200, 162, 90, ${((1 - p) * 0.65).toFixed(2)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Travelling harmonic bead
        ctx.fillStyle = IVORY;
        ctx.beginPath();
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = OCHRE;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.restore();
        return;
      } else {
        // Handoff arrived -> ignite next stroke bloom!
        this.spawnRipple(
          this.chordHandoff.to.x,
          this.chordHandoff.to.y,
          nowMs,
          400,
          40,
          OCHRE
        );
        this.chordHandoff = null;
        this.strokeBloomStartMs = nowMs;
      }
    }

    // 4. Active Epicycle Chain + Ignition Bloom + Precision Drafting Nib
    const current = this.solvedStrokes[this.activeSolvedIdx];
    if (current && current.terms.length > 0) {
      const N = current.terms.length;
      const harmonicLimit = Math.min(state.epicycleHarmonics, N);
      const bloomRaw = (nowMs - this.strokeBloomStartMs) / 300;
      const isBlooming = bloomRaw < 1;
      const bloomScale = isBlooming ? easeOutCubic(bloomRaw) : 1;

      const tAngle = (this.solvedStep / N) * Math.PI * 2;
      const tip = this.drawHorologyEpicycleChain(
        ctx,
        vp,
        current.center,
        current.terms,
        tAngle,
        harmonicLimit,
        bloomScale,
        1,
        nowMs
      );

      // Only record trace & advance phase once the 300ms ignition bloom settles (>0.82)
      if (!isBlooming || bloomRaw > 0.82) {
        const prevTip = current.trace[current.trace.length - 1];
        current.trace.push({ x: tip.x, y: tip.y });

        if (prevTip) {
          const dx = tip.x - prevTip.x;
          const dy = tip.y - prevTip.y;
          const speed = Math.hypot(dx, dy);
          // Emit delicate calligraphy dust motes on graceful motion
          if (speed > 2.2 && this.solvedStep % 2 === 0) {
            this.spawnInkMote(tip.x, tip.y, dx, dy, nowMs, current.color);
          }
        }

        // Precision rotating 4-point compass drafting nib at the pen tip
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(nowMs * 0.004);
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(-7.5, 0);
        ctx.lineTo(-3.2, 0);
        ctx.moveTo(3.2, 0);
        ctx.lineTo(7.5, 0);
        ctx.moveTo(0, -7.5);
        ctx.lineTo(0, -3.2);
        ctx.moveTo(0, 3.2);
        ctx.lineTo(0, 7.5);
        ctx.stroke();

        ctx.fillStyle = current.color;
        ctx.beginPath();
        ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.restore();

        this.solvedStep += 1;
        if (this.solvedStep >= N) {
          // Completion seal ripple at the stroke's closing point
          this.spawnRipple(tip.x, tip.y, nowMs, 480, 34, current.color);

          if (state.sketchMode === 'single') {
            this.singleCompletedTrace = {
              points: current.trace.slice(),
              color: current.color,
            };
            // Smoothly retract & dissolve the epicycles over 420ms
            this.singleOutro = {
              bornAt: nowMs,
              durationMs: 420,
              center: current.center,
              terms: current.terms,
              angle: tAngle,
              harmonicLimit,
            };
            this.solvedStep = 0;
            state.sketchPlaying = false;
          } else {
            this.solvedStep = 0;
            const prevEnd = { x: tip.x, y: tip.y };
            this.activeSolvedIdx += 1;
            if (this.activeSolvedIdx >= this.solvedStrokes.length) {
              this.activeSolvedIdx = 0;
              for (const st of this.solvedStrokes) st.trace = [];
            }
            const nextStroke = this.solvedStrokes[this.activeSolvedIdx];
            if (nextStroke && this.solvedStrokes.length > 1) {
              this.chordHandoff = {
                from: prevEnd,
                to: {
                  x: vp.dx + nextStroke.center.x * vp.drawW,
                  y: vp.dy + nextStroke.center.y * vp.drawH,
                },
                bornAt: nowMs,
                durationMs: 220,
                color: nextStroke.color,
              };
            } else {
              this.strokeBloomStartMs = nowMs;
            }
          }
        }
      }
    }

    ctx.restore();
  }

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

      const targetScale = isHovered && !disabled ? 1.1 : 1.0;
      this.hoverScales[m.id] += (targetScale - this.hoverScales[m.id]) * 0.2;
      const scale = this.hoverScales[m.id];
      const R = m.r * scale;

      ctx.save();
      ctx.translate(m.cx, m.cy);

      ctx.fillStyle = isActive
        ? 'rgba(217, 78, 42, 0.16)'
        : 'rgba(12, 13, 14, 0.80)';
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();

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

      const accent = disabled
        ? 'rgba(239, 236, 228, 0.26)'
        : isActive
          ? CARMINE
          : isHovered
            ? OCHRE
            : IVORY;

      if (m.id === 'toggle-fourier') {
        const speed = isHovered ? 3.2 : isActive ? 2.1 : 0.9;
        const r1 = R * 0.44;
        const r2 = R * 0.22;
        const a1 = t * speed;
        const a2 = -t * speed * 2.1;

        ctx.strokeStyle = disabled ? 'rgba(239,236,228,0.16)' : 'rgba(239,236,228,0.38)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(0, 0, r1, 0, Math.PI * 2);
        ctx.stroke();

        const x1 = Math.cos(a1) * r1;
        const y1 = Math.sin(a1) * r1;

        ctx.strokeStyle = isActive ? CARMINE : OCHRE;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(x1, y1, r2, 0, Math.PI * 2);
        ctx.stroke();

        const x2 = x1 + Math.cos(a2) * r2;
        const y2 = y1 + Math.sin(a2) * r2;

        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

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

        ctx.fillStyle = isActive ? IVORY : CARMINE;
        ctx.beginPath();
        ctx.arc(x2, y2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.id === 'toggle-eraser') {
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

        ctx.strokeStyle = state.eraserActive ? IVORY : CELADON;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(0, 0, irisR * breath, 0, Math.PI * 2);
        ctx.stroke();
      } else {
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

      if (isHovered && !disabled && dwellProgress > 0) {
        ctx.strokeStyle = CARMINE;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, R + 3.5, -Math.PI / 2, -Math.PI / 2 + dwellProgress * Math.PI * 2);
        ctx.stroke();
      }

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

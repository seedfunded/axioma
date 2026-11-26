import type { BlinkPulse, PlaygroundState, TelemetryFrame, Vec2, VideoViewport } from '../types';
import {
  computeComplexDFT,
  resampleWithCenter,
  type EpicycleTerm,
} from '../math/fourier';
import { sampleLissajous, sampleRose } from '../math/parametric';
import { AirSketchEngine } from '../vision/airSketchEngine';

const IVORY = '#F4F1EA';
const CARMINE = '#E85D38';
const CELADON = '#66C4AC';
const OCHRE = '#DFB86B';
const HALO = 'rgba(10, 11, 13, 0.88)';

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface ColoredStroke {
  points: Vec2[];
  color: string;
}

interface TraceNode {
  x: number;
  y: number;
  width: number;
}

interface SolvedStroke {
  center: Vec2;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  terms: EpicycleTerm[];
  isOpen: boolean;
  forwardSteps: number;
  durationMs: number;
  trace: TraceNode[];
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

function easeInOutSine(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHsl(c: RGB): { h: number; s: number; l: number } {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

/**
 * Generates a curated 3-color editorial harmonic triad derived from the user's chosen ink color.
 * Keeps the path genuinely alive with refined mineral/astronomical color harmonies (never generic rainbow).
 */
function buildHarmonicTriad(baseHex: string): [RGB, RGB, RGB] {
  const base = hexToRgb(baseHex);
  const hsl = rgbToHsl(base);

  // Neutral / Archival Ivory ink -> Ivory <-> Burnished Gold <-> Mineral Celadon
  if (hsl.s < 0.16) {
    return [
      base,
      { r: 226, g: 188, b: 112 }, // Burnished Ochre
      { r: 108, g: 202, b: 178 }, // Luminous Celadon
    ];
  }

  const warm = hslToRgb(
    hsl.h + 34,
    Math.min(0.92, Math.max(0.58, hsl.s + 0.1)),
    Math.min(0.74, Math.max(0.54, hsl.l + 0.08))
  );
  const cool = hslToRgb(
    hsl.h - 46,
    Math.min(0.88, Math.max(0.55, hsl.s + 0.06)),
    Math.min(0.72, Math.max(0.52, hsl.l + 0.05))
  );
  return [base, warm, cool];
}

function sampleTriadColor(triad: [RGB, RGB, RGB], frac: number, phaseOffset: number): string {
  const u = (((frac * 1.45 + phaseOffset) % 1) + 1) % 1;
  let a: RGB;
  let b: RGB;
  let t: number;

  if (u < 0.333) {
    a = triad[0];
    b = triad[1];
    t = u / 0.333;
  } else if (u < 0.666) {
    a = triad[1];
    b = triad[2];
    t = (u - 0.333) / 0.333;
  } else {
    a = triad[2];
    b = triad[0];
    t = (u - 0.666) / 0.334;
  }

  const r = Math.round(a.r + (b.r - a.r) * t);
  const g = Math.round(a.g + (b.g - a.g) * t);
  const bl = Math.round(a.b + (b.b - a.b) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

export class PlaygroundLayerRenderer {
  private readonly airSketch = new AirSketchEngine();

  private drawnStrokes: ColoredStroke[] = [];
  private activeStroke: Vec2[] = [];

  private solvedStrokes: SolvedStroke[] = [];
  private singleCompletedTrace: { points: TraceNode[]; color: string } | null = null;
  private activeSolvedIdx = 0;

  // Time-based cinematic Fourier playback state
  private strokeBloomStartMs = 0;
  private strokeTraceStartMs = 0;
  private lastSampledProgress = 0;
  private ripples: HarmonicRipple[] = [];
  private inkMotes: InkMote[] = [];
  private chordHandoff: ChordHandoff | null = null;
  private singleOutro: EpicycleOutro | null = null;

  // Living on-camera spatial medallion state (Multi-Stroke mode: 0.5s hold)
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
    this.lastSampledProgress = 0;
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

      let minX = 1;
      let maxX = 0;
      let minY = 1;
      let maxY = 0;
      let pathLen = 0;
      for (let i = 0; i < smoothed.length; i++) {
        const p = smoothed[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (i > 0) {
          pathLen += Math.hypot(p.x - smoothed[i - 1].x, p.y - smoothed[i - 1].y);
        }
      }

      const sampleCount = Math.max(76, Math.min(120, Math.round(64 + pathLen * 65)));
      const res = resampleWithCenter(smoothed, sampleCount);
      if (!res) continue;

      const terms = computeComplexDFT(res.centered);
      const durationMs = Math.max(1250, Math.min(2200, 1050 + pathLen * 720));

      this.solvedStrokes.push({
        center: res.center,
        bounds: { minX, maxX, minY, maxY },
        terms,
        isOpen: res.isOpen,
        forwardSteps: res.forwardSteps,
        durationMs,
        trace: [],
        color: raw.color,
      });
    }

    if (this.solvedStrokes.length > 0) {
      this.activeSolvedIdx = 0;
      this.strokeBloomStartMs = nowMs;
      this.strokeTraceStartMs = nowMs + 280;
      this.lastSampledProgress = 0;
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
                560,
                64,
                OCHRE
              );
            }
          }
        } else {
          this.activeStroke = [];
        }
      }
    }

    if (state.sketchPlaying && this.solvedStrokes.length > 0) {
      this.drawSolvedMultiStrokeFourier(ctx, vp, state, nowMs);
    } else if (!isMulti && this.singleCompletedTrace && this.singleCompletedTrace.points.length > 1) {
      this.drawLivingCompletedArtwork(ctx, this.singleCompletedTrace.points, this.singleCompletedTrace.color, nowMs);
      if (this.singleOutro) {
        this.drawRetractingOutro(ctx, vp, nowMs);
      }
    } else {
      this.drawRecordedStrokes(ctx, vp, state.sketchColor);
    }

    this.drawHarmonicRipples(ctx, nowMs);
    this.drawInkMotes(ctx, nowMs);

    if (isMulti) {
      this.drawLivingMedallions(ctx, medallions, state, nowMs, dwellProgress);
    }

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

    ctx.save();
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    let statusText: string;
    if (!isMulti) {
      statusText = state.isDrawingStroke
        ? '● AIR-WRITING — OPEN HAND (2+ FINGERS) TO AUTO-RUN FOURIER'
        : state.sketchPlaying
          ? 'HARMONIC SYNTHESIS LIVE — AUTO-STOPS ON COMPLETION'
          : this.singleCompletedTrace
            ? 'HARMONIC PRINT COMPLETE — POINT 1 FINGER TO WRITE NEW'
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
    ctx.fillStyle = 'rgba(12, 13, 14, 0.84)';
    ctx.fillRect(20, h - 38, tw + 18, 22);
    ctx.strokeStyle = state.eraserActive
      ? CARMINE
      : state.isDrawingStroke
        ? state.sketchColor
        : 'rgba(223, 184, 107, 0.65)';
    ctx.lineWidth = 0.9;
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
    if (this.inkMotes.length > 42) return;
    const mag = Math.max(0.5, Math.hypot(dx, dy));
    const nx = -dy / mag;
    const ny = dx / mag;
    const side = Math.random() > 0.5 ? 1 : -1;
    const drift = (0.45 + Math.random() * 0.65) * side;
    this.inkMotes.push({
      x,
      y,
      vx: nx * drift - (dx / mag) * 0.35,
      vy: ny * drift - (dy / mag) * 0.35,
      bornAt: nowMs,
      lifeMs: 320 + Math.random() * 180,
      color,
      size: 1.6 + Math.random() * 1.3,
    });
  }

  private drawHarmonicRipples(ctx: CanvasRenderingContext2D, nowMs: number): void {
    this.ripples = this.ripples.filter((r) => nowMs - r.bornAt < r.durationMs);
    if (this.ripples.length === 0) return;

    ctx.save();
    for (const r of this.ripples) {
      const p = (nowMs - r.bornAt) / r.durationMs;
      const ease = easeOutCubic(p);
      const radius = 8 + ease * r.maxRadius;
      const alpha = (1 - p) * 0.94;

      // Obsidian contrast halo so ripple reads cleanly on bright camera areas
      ctx.globalAlpha = alpha * 0.65;
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.7;
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 1.05;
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

      const rad = m.size * (1 - p * 0.35);
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.fillStyle = HALO;
      ctx.beginPath();
      ctx.arc(m.x, m.y, rad + 1.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = (1 - p) * 0.95;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, rad, 0, Math.PI * 2);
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
      this.airSketch.drawSmoothStroke(ctx, stroke.points, vp, stroke.color, 2.8, HALO);
    }

    if (this.activeStroke.length > 1) {
      this.airSketch.drawSmoothStroke(ctx, this.activeStroke, vp, activeColor, 3.1, HALO);
    }
    ctx.restore();
  }

  /**
   * Living Multi-Color Calligraphic Ribbon:
   * Flows smoothly across a bespoke 3-tone harmonic color triad derived from the chosen ink,
   * framed by a bold obsidian drafting halo and a bright archival ivory inner filament.
   */
  private drawCalligraphicRibbon(
    ctx: CanvasRenderingContext2D,
    pts: TraceNode[],
    baseColor: string,
    isActive: boolean,
    nowMs: number
  ): void {
    if (pts.length < 2) return;

    const triad = buildHarmonicTriad(baseColor);
    const phaseShift = nowMs * 0.00018;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Bold obsidian drafting halo (makes every curve pop clearly over any webcam room)
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = HALO;
    ctx.lineWidth = 7.4;
    ctx.stroke();

    // 2. Variable-width living harmonic color combination segments
    const denom = Math.max(1, pts.length - 1);
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      ctx.strokeStyle = sampleTriadColor(triad, i / denom, phaseShift);
      ctx.lineWidth = p1.width * 1.24;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }

    // 3. Crisp luminous archival ivory inner filament
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.52)';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // 4. Dramatic wet-ink leading sheen right behind the active nib
    if (isActive && pts.length > 4) {
      const tailLen = Math.min(22, pts.length - 1);
      const startIdx = pts.length - 1 - tailLen;
      for (let i = startIdx; i < pts.length - 1; i++) {
        const frac = (i - startIdx) / tailLen;
        ctx.strokeStyle = IVORY;
        ctx.globalAlpha = frac * 0.95;
        ctx.lineWidth = 1.1 + frac * 1.9;
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  /**
   * Living Harmonic Print: completed artwork breathes continuously with living
   * triad color drift, a bold gliding phase-light glint, and breathing jewel nodes.
   */
  private drawLivingCompletedArtwork(
    ctx: CanvasRenderingContext2D,
    pts: TraceNode[],
    color: string,
    nowMs: number
  ): void {
    this.drawCalligraphicRibbon(ctx, pts, color, false, nowMs);
    if (pts.length < 8) return;

    const tSec = nowMs * 0.001;
    const cycle = (tSec * 0.42) % 1;
    const headIdx = Math.floor(cycle * (pts.length - 1));
    const glintLen = Math.min(22, Math.max(8, Math.floor(pts.length * 0.16)));

    ctx.save();
    ctx.lineCap = 'round';
    for (let k = 0; k < glintLen; k++) {
      const idx = headIdx - k;
      if (idx < 1) break;
      const frac = 1 - k / glintLen;
      ctx.globalAlpha = frac * 0.52;
      ctx.strokeStyle = OCHRE;
      ctx.lineWidth = 2.6 + frac * 2.4;
      ctx.beginPath();
      ctx.moveTo(pts[idx - 1].x, pts[idx - 1].y);
      ctx.lineTo(pts[idx].x, pts[idx].y);
      ctx.stroke();

      ctx.globalAlpha = frac * 0.96;
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 1.2 + frac * 1.8;
      ctx.beginPath();
      ctx.moveTo(pts[idx - 1].x, pts[idx - 1].y);
      ctx.lineTo(pts[idx].x, pts[idx].y);
      ctx.stroke();
    }

    const anchors = [0, Math.floor(pts.length * 0.5), pts.length - 1];
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 2.6);
    for (const idx of anchors) {
      const p = pts[idx];
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#0C0D0E';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.2 + pulse * 1.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.72 + pulse * 0.28;
      ctx.strokeStyle = OCHRE;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = IVORY;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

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
      nowMs,
      false
    );
  }

  private evalEpicycleTip(
    vp: VideoViewport,
    center: Vec2,
    terms: EpicycleTerm[],
    tAngle: number,
    harmonicLimit: number
  ): Vec2 {
    let x = vp.dx + center.x * vp.drawW;
    let y = vp.dy + center.y * vp.drawH;
    for (let i = 0; i < harmonicLimit; i++) {
      const term = terms[i];
      const angle = term.freq * tAngle + term.phase;
      x += term.amp * vp.drawW * Math.cos(angle);
      y += term.amp * vp.drawH * Math.sin(angle);
    }
    return { x, y };
  }

  /**
   * High-Contrast Swiss Astronomical Orrery Epicycle Chain:
   * Every primary ring, linkage, filament, and spectrum bar is backed by an obsidian
   * contrast halo so it stands out unmistakably over live webcam video.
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
    nowMs: number,
    showArtFilaments: boolean
  ): Vec2 {
    const cx = vp.dx + center.x * vp.drawW;
    const cy = vp.dy + center.y * vp.drawH;
    let x = cx;
    let y = cy;
    const tSec = nowMs * 0.001;
    const primaryJoints: Vec2[] = [];
    const primaryMetals = [OCHRE, CELADON, CARMINE, IVORY];

    ctx.save();

    // Anchor centroid jewel
    ctx.globalAlpha = 0.92 * opacityMul;
    ctx.fillStyle = '#0C0D0E';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5 * bloomScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = OCHRE;
    ctx.lineWidth = 1.5;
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

      if (i < 4) primaryJoints.push({ x, y });

      const rVis = (Math.abs(rx) + Math.abs(ry)) * 0.5;
      if (rVis <= 1.6) continue;

      const isPrimary = i < 4;
      const depthFade = Math.max(0.28, 1 - i / Math.max(12, harmonicLimit * 0.65));
      const metal = primaryMetals[i] ?? IVORY;

      // Obsidian halo behind primary orbits for crisp visibility over live webcam
      if (isPrimary) {
        ctx.globalAlpha = 0.58 * opacityMul;
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.ellipse(prevX, prevY, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Orbit ring
      ctx.globalAlpha = (isPrimary ? 0.72 : 0.32 * depthFade) * opacityMul;
      ctx.strokeStyle = isPrimary ? metal : IVORY;
      ctx.lineWidth = isPrimary ? 1.35 : 0.8;
      ctx.beginPath();
      ctx.ellipse(prevX, prevY, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
      ctx.stroke();

      // Bold vernier arc + astronomical degree graduations on primary orbits
      if (isPrimary && rVis > 14) {
        ctx.globalAlpha = 0.96 * opacityMul;
        ctx.strokeStyle = metal;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.ellipse(prevX, prevY, Math.abs(rx), Math.abs(ry), 0, angle - 0.48, angle + 0.48);
        ctx.stroke();

        const ticks = i === 0 ? 24 : 12;
        ctx.globalAlpha = 0.62 * opacityMul;
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 0.95;
        for (let k = 0; k < ticks; k++) {
          const ta = (k / ticks) * Math.PI * 2 + tSec * 0.08 * (i % 2 === 0 ? 1 : -1);
          const innerFrac = k % 3 === 0 ? 0.87 : 0.93;
          const cosT = Math.cos(ta);
          const sinT = Math.sin(ta);
          ctx.beginPath();
          ctx.moveTo(prevX + cosT * Math.abs(rx) * innerFrac, prevY + sinT * Math.abs(ry) * innerFrac);
          ctx.lineTo(prevX + cosT * Math.abs(rx), prevY + sinT * Math.abs(ry));
          ctx.stroke();
        }
      }

      // Articulated brass linkage arm with dark contrast halo
      if (isPrimary) {
        ctx.globalAlpha = 0.72 * opacityMul;
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(x, y);
        ctx.stroke();
      }

      ctx.globalAlpha = (isPrimary ? 0.96 : 0.65 * depthFade) * opacityMul;
      ctx.strokeStyle = isPrimary ? metal : OCHRE;
      ctx.lineWidth = isPrimary ? 1.75 : 1.0;
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(x, y);
      ctx.stroke();

      // Obsidian-cored pivot jewel on primary joints
      if (isPrimary) {
        ctx.globalAlpha = 0.96 * opacityMul;
        ctx.fillStyle = '#0C0D0E';
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = metal;
        ctx.lineWidth = 1.35;
        ctx.stroke();
      }
    }

    // Noticeable Kinetic Harmonic String-Art Filaments connecting primary pivots to the live pen nib
    if (showArtFilaments && primaryJoints.length >= 2) {
      for (let j = 0; j < Math.min(3, primaryJoints.length); j++) {
        const pj = primaryJoints[j];
        const col = primaryMetals[j];

        ctx.globalAlpha = 0.35 * opacityMul;
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(pj.x, pj.y);
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.globalAlpha = 0.62 * opacityMul;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(pj.x, pj.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      }

      // Live 12-bar Harmonic Spectrum |X_k| mounted on a crisp smoked-obsidian micro-plate
      const barCount = Math.min(12, terms.length);
      const maxAmp = Math.max(1e-4, terms[0]?.amp ?? 1);
      const step = 5.4;
      const specW = barCount * step + 10;
      const specH = 26;
      const sx0 = cx - specW * 0.5;
      const sy0 = cy + 16;

      ctx.globalAlpha = 0.82 * opacityMul;
      ctx.fillStyle = 'rgba(10, 11, 13, 0.78)';
      ctx.fillRect(sx0, sy0, specW, specH);
      ctx.strokeStyle = 'rgba(223, 184, 107, 0.55)';
      ctx.lineWidth = 0.85;
      ctx.strokeRect(sx0, sy0, specW, specH);

      ctx.globalAlpha = 0.94 * opacityMul;
      for (let b = 0; b < barCount; b++) {
        const term = terms[b];
        const phasePulse = 0.62 + 0.38 * Math.abs(Math.cos(term.freq * tAngle + term.phase));
        const bh = Math.max(3, (term.amp / maxAmp) * 19 * phasePulse * bloomScale);
        ctx.fillStyle = b < 3 ? OCHRE : b < 7 ? CELADON : IVORY;
        ctx.fillRect(sx0 + 6 + b * step, sy0 + specH * 0.5 - bh * 0.5, 3.0, bh);
      }
    }

    ctx.restore();
    return { x, y };
  }

  /**
   * High-contrast orthogonal x(t) and y(t) projection guides & framing brackets.
   */
  private drawHarmonicProjectionAxes(
    ctx: CanvasRenderingContext2D,
    vp: VideoViewport,
    bounds: SolvedStroke['bounds'],
    tip: Vec2,
    inkColor: string
  ): void {
    const pad = 18;
    const left = vp.dx + bounds.minX * vp.drawW - pad;
    const right = vp.dx + bounds.maxX * vp.drawW + pad;
    const top = vp.dy + bounds.minY * vp.drawH - pad;
    const bottom = vp.dy + bounds.maxY * vp.drawH + pad;

    ctx.save();
    // Crisp corner framing brackets with dark backing
    const br = 11;
    const corners: [number, number, number, number][] = [
      [left, top, 1, 1],
      [right, top, -1, 1],
      [left, bottom, 1, -1],
      [right, bottom, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx + dx * br, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * br);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(244, 241, 234, 0.62)';
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }

    // Orthogonal x(t) and y(t) projection hairlines
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(223, 184, 107, 0.62)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(tip.x, top);
    ctx.lineTo(tip.x, bottom);
    ctx.moveTo(left, tip.y);
    ctx.lineTo(right, tip.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crisp moving projection beads on top and left rails
    for (const [px, py] of [
      [tip.x, top],
      [left, tip.y],
    ]) {
      ctx.fillStyle = '#0C0D0E';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    ctx.restore();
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

    // 1. Dashed drafting-blueprint ghost of original hand strokes
    ctx.save();
    ctx.setLineDash([4, 5]);
    for (const stroke of this.drawnStrokes) {
      this.airSketch.drawSmoothStroke(
        ctx,
        stroke.points,
        vp,
        'rgba(244, 241, 234, 0.24)',
        1.1,
        'rgba(10, 11, 13, 0.35)'
      );
    }
    ctx.restore();

    // 2. Render all completed & active living multi-color calligraphic ribbons
    for (let s = 0; s < this.solvedStrokes.length; s++) {
      const st = this.solvedStrokes[s];
      if (st.trace.length < 2) continue;
      this.drawCalligraphicRibbon(ctx, st.trace, st.color, s === this.activeSolvedIdx, nowMs);
    }

    // 3. Multi-Stroke Harmonic Chord Handoff
    if (this.chordHandoff) {
      const p = (nowMs - this.chordHandoff.bornAt) / this.chordHandoff.durationMs;
      if (p < 1) {
        const ease = easeOutCubic(p);
        const { from, to } = this.chordHandoff;
        const bx = from.x + (to.x - from.x) * ease;
        const by = from.y + (to.y - from.y) * ease;

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = `rgba(223, 184, 107, ${((1 - p) * 0.9).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#0C0D0E';
        ctx.beginPath();
        ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = OCHRE;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.fillStyle = IVORY;
        ctx.beginPath();
        ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.restore();
        return;
      } else {
        this.spawnRipple(this.chordHandoff.to.x, this.chordHandoff.to.y, nowMs, 460, 52, OCHRE);
        this.chordHandoff = null;
        this.strokeBloomStartMs = nowMs;
        this.strokeTraceStartMs = nowMs + 260;
        this.lastSampledProgress = 0;
      }
    }

    // 4. Active Epicycle Orrery + Time-Normalized Cinematic Tracing
    const current = this.solvedStrokes[this.activeSolvedIdx];
    if (current && current.terms.length > 0) {
      const harmonicLimit = Math.min(state.epicycleHarmonics, current.terms.length);
      const bloomRaw = (nowMs - this.strokeBloomStartMs) / 280;
      const isBlooming = bloomRaw < 1;
      const bloomScale = isBlooming ? easeOutCubic(bloomRaw) : 1;

      const maxAngle = current.isOpen
        ? ((current.forwardSteps - 1) / Math.max(1, current.terms.length)) * Math.PI * 2
        : Math.PI * 2;

      const rawProg = isBlooming
        ? 0
        : Math.max(0, Math.min(1, (nowMs - this.strokeTraceStartMs) / current.durationMs));
      const easedProg = easeInOutSine(rawProg);
      const tAngle = easedProg * maxAngle;

      if (!isBlooming && easedProg > this.lastSampledProgress) {
        const subSteps = Math.max(1, Math.min(8, Math.ceil((easedProg - this.lastSampledProgress) * 140)));
        for (let k = 1; k <= subSteps; k++) {
          const pSub =
            this.lastSampledProgress + (easedProg - this.lastSampledProgress) * (k / subSteps);
          const pt = this.evalEpicycleTip(
            vp,
            current.center,
            current.terms,
            pSub * maxAngle,
            harmonicLimit
          );
          const prev = current.trace[current.trace.length - 1];
          const stepDist = prev ? Math.hypot(pt.x - prev.x, pt.y - prev.y) : 2.5;
          const targetWidth = Math.max(1.9, Math.min(3.8, 3.9 - stepDist * 0.22));
          const smoothWidth = prev ? prev.width * 0.65 + targetWidth * 0.35 : 2.8;
          current.trace.push({ x: pt.x, y: pt.y, width: smoothWidth });
        }
        this.lastSampledProgress = easedProg;
      }

      const tip = this.drawHorologyEpicycleChain(
        ctx,
        vp,
        current.center,
        current.terms,
        tAngle,
        harmonicLimit,
        bloomScale,
        1,
        nowMs,
        !isBlooming
      );

      if (!isBlooming) {
        this.drawHarmonicProjectionAxes(ctx, vp, current.bounds, tip, current.color);

        if (current.trace.length >= 2) {
          const a = current.trace[current.trace.length - 2];
          const b = current.trace[current.trace.length - 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (Math.hypot(dx, dy) > 1.6 && Math.random() < 0.55) {
            const triad = buildHarmonicTriad(current.color);
            const moteCol = sampleTriadColor(triad, rawProg, nowMs * 0.00018);
            this.spawnInkMote(tip.x, tip.y, dx, dy, nowMs, moteCol);
          }
        }

        // Bold precision rotating 4-point compass drafting nib with obsidian halo
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(nowMs * 0.0045);

        ctx.strokeStyle = HALO;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(-4, 0);
        ctx.moveTo(4, 0);
        ctx.lineTo(10, 0);
        ctx.moveTo(0, -10);
        ctx.lineTo(0, -4);
        ctx.moveTo(0, 4);
        ctx.lineTo(0, 10);
        ctx.stroke();

        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.fillStyle = '#0C0D0E';
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = current.color;
        ctx.beginPath();
        ctx.arc(0, 0, 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();

        if (rawProg >= 1) {
          this.spawnRipple(tip.x, tip.y, nowMs, 560, 46, current.color);

          if (state.sketchMode === 'single') {
            this.singleCompletedTrace = {
              points: current.trace.slice(),
              color: current.color,
            };
            this.singleOutro = {
              bornAt: nowMs,
              durationMs: 440,
              center: current.center,
              terms: current.terms,
              angle: tAngle,
              harmonicLimit,
            };
            state.sketchPlaying = false;
          } else {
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
                durationMs: 240,
                color: nextStroke.color,
              };
            } else {
              this.strokeBloomStartMs = nowMs;
              this.strokeTraceStartMs = nowMs + 280;
              this.lastSampledProgress = 0;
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
        ? 'rgba(232, 93, 56, 0.20)'
        : 'rgba(10, 11, 13, 0.84)';
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();

      const tickCount = 12;
      const bezelSpin = isActive ? t * 0.45 : t * 0.12;
      ctx.strokeStyle = disabled
        ? 'rgba(244, 241, 234, 0.16)'
        : isActive
          ? 'rgba(232, 93, 56, 0.84)'
          : isHovered
            ? OCHRE
            : 'rgba(244, 241, 234, 0.46)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < tickCount; i++) {
        const a = (i / tickCount) * Math.PI * 2 + bezelSpin;
        const inner = R - (i % 3 === 0 ? 4.8 : 2.6);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
        ctx.stroke();
      }

      const accent = disabled
        ? 'rgba(244, 241, 234, 0.28)'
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

        ctx.strokeStyle = disabled ? 'rgba(244,241,234,0.18)' : 'rgba(244,241,234,0.48)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(0, 0, r1, 0, Math.PI * 2);
        ctx.stroke();

        const x1 = Math.cos(a1) * r1;
        const y1 = Math.sin(a1) * r1;

        ctx.strokeStyle = isActive ? CARMINE : OCHRE;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(x1, y1, r2, 0, Math.PI * 2);
        ctx.stroke();

        const x2 = x1 + Math.cos(a2) * r2;
        const y2 = y1 + Math.sin(a2) * r2;

        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (state.sketchPlaying) {
          ctx.save();
          ctx.rotate(t * 0.6);
          ctx.strokeStyle = CARMINE;
          ctx.lineWidth = 1.45;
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
        ctx.arc(x2, y2, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.id === 'toggle-eraser') {
        const blades = 6;
        const breath = state.eraserActive
          ? 0.42 + Math.sin(t * 3.0) * 0.08
          : 0.28 + Math.sin(t * 1.4) * 0.08 + (isHovered ? 0.12 : 0);
        const irisR = R * 0.56;
        const spin = state.eraserActive ? t * 0.9 : t * 0.2;

        ctx.strokeStyle = state.eraserActive ? CARMINE : accent;
        ctx.lineWidth = 1.05;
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
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.arc(0, 0, irisR * breath, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const osc = Math.sin(t * 1.8) * 0.22;
        const arcR = R * (isHovered ? 0.52 - dwellProgress * 0.24 : 0.52);

        ctx.strokeStyle = isHovered ? CARMINE : OCHRE;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, arcR, osc, osc + Math.PI * 0.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, arcR, osc + Math.PI, osc + Math.PI * 1.65);
        ctx.stroke();

        const arm = R * 0.3;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-arm, -arm);
        ctx.lineTo(arm, arm);
        ctx.moveTo(arm, -arm);
        ctx.lineTo(-arm, arm);
        ctx.stroke();
      }

      if (isHovered && !disabled && dwellProgress > 0) {
        ctx.strokeStyle = CARMINE;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, R + 3.5, -Math.PI / 2, -Math.PI / 2 + dwellProgress * Math.PI * 2);
        ctx.stroke();
      }

      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = disabled ? 'rgba(244, 241, 234, 0.34)' : isActive ? CARMINE : IVORY;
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
        ctx.fillStyle = 'rgba(232, 93, 56, 0.24)';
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
      ctx.lineWidth = isActivelyErasing ? 1.8 : 1.35;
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
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isDrawing ? inkColor : isHoveringBtn ? OCHRE : IVORY;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (isHoveringBtn && dwellProgress > 0) {
      ctx.strokeStyle = CARMINE;
      ctx.lineWidth = 2.8;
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
    ctx.arc(pt.x, pt.y, isDrawing ? 3.6 : 2.3, 0, Math.PI * 2);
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

      ctx.strokeStyle = `rgba(232, 93, 56, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(244, 241, 234, ${(alpha * 0.45).toFixed(2)})`;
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
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.16)';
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
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.14)';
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

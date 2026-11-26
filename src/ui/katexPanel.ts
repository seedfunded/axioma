import katex from 'katex';
import type { AppState, TelemetryFrame } from '../types';
import { PHI } from '../math/metrics';

function renderTex(tex: string): string {
  return katex.renderToString(tex, {
    throwOnError: false,
    displayMode: true,
    strict: false,
  });
}

const PATTERN_LABELS: Record<string, string> = {
  'golden-grid': 'Golden Armature φ',
  phyllotaxis: 'Phyllotaxis 137.5°',
  vesica: 'Seed of Life',
  honeycomb: 'Hex Honeycomb',
  platonic: 'Platonic Octahedron',
};

export class KatexInspector {
  private lastRenderMs = 0;
  private readonly intervalMs = 100;

  public update(
    container: HTMLElement,
    frame: TelemetryFrame,
    state: AppState,
    lissajous: { a: number; b: number; delta: number },
    rose: { n: number; d: number }
  ): void {
    const now = performance.now();
    if (now - this.lastRenderMs < this.intervalMs) return;
    this.lastRenderMs = now;

    if (state.activeTab === 'equations') {
      this.renderEquationsTab(container, frame);
    } else if (state.activeTab === 'geometry') {
      this.renderGeometryTab(container, frame);
    } else {
      this.renderPlaygroundTab(container, frame, state, lissajous, rose);
    }
  }

  private renderEquationsTab(container: HTMLElement, frame: TelemetryFrame): void {
    const f = frame.face;
    const m = f.mouth;
    const h = frame.hands[0];
    const p = frame.pose;

    const earFormula = renderTex(
      `\\text{EAR} = \\frac{\\|p_2 - p_6\\| + \\|p_3 - p_5\\|}{2\\|p_1 - p_4\\|} = ${
        f.detected ? f.earAvg.toFixed(3) : '\\text{—}'
      }`
    );

    const oralFormula = renderTex(
      `\\text{MAR} = \\frac{\\|p_{13} - p_{14}\\|}{\\|p_{78} - p_{308}\\|} = ${
        f.detected ? m.mar.toFixed(3) : '\\text{—}'
      },\\quad \\tau_{\\text{tongue}} = ${(m.tongueOut * 100).toFixed(0)}\\%`
    );

    const handVelFormula = h
      ? renderTex(
          `\\|\\vec{v}\\| = \\left\\|\\frac{d\\vec{r}}{dt}\\right\\| = ${h.velocity.toFixed(
            2
          )}\\;\\text{u/s},\\quad \\|\\vec{a}\\| = ${Math.abs(h.acceleration).toFixed(1)}`
        )
      : renderTex(`\\|\\vec{v}\\| = \\left\\|\\frac{d\\vec{r}}{dt}\\right\\| = \\text{awaiting hand}`);

    const jointFormula = h
      ? renderTex(
          `\\theta_{\\text{index}} = \\arccos\\!\\left(\\frac{\\vec{u}\\cdot\\vec{v}}{\\|\\vec{u}\\|\\|\\vec{v}\\|}\\right) = ${h.indexJointAngleDeg.toFixed(
            1
          )}^{\\circ}`
        )
      : renderTex(
          `\\theta_{\\text{index}} = \\arccos\\!\\left(\\frac{\\vec{u}\\cdot\\vec{v}}{\\|\\vec{u}\\|\\|\\vec{v}\\|}\\right)`
        );

    const armFormula = p.detected
      ? renderTex(
          `\\theta_L = ${
            p.leftElbowAngleDeg !== null ? `${p.leftElbowAngleDeg.toFixed(0)}^{\\circ}` : '\\text{—}'
          },\\quad \\theta_R = ${
            p.rightElbowAngleDeg !== null ? `${p.rightElbowAngleDeg.toFixed(0)}^{\\circ}` : '\\text{—}'
          },\\quad \\psi_{\\text{sh}} = ${p.shoulderTiltDeg.toFixed(1)}^{\\circ}`
        )
      : renderTex(`\\theta_{\\text{elbow}} = \\arccos(\\hat{u}_{\\text{upper}}\\cdot\\hat{u}_{\\text{forearm}})`);

    const eulerFormula = f.detected
      ? renderTex(
          `(\\alpha, \\beta, \\gamma) = (${f.pitchDeg.toFixed(1)}^{\\circ},\\; ${f.yawDeg.toFixed(
            1
          )}^{\\circ},\\; ${f.rollDeg.toFixed(1)}^{\\circ})`
        )
      : renderTex(`(\\alpha, \\beta, \\gamma) = \\text{Euler}(R_{3\\times 3})`);

    const earPercent = Math.min(100, Math.max(0, (f.earAvg / 0.38) * 100));

    const nonPrimaryEntities = frame.entities.filter(
      (e) => !(e.category === 'human' && e.index === 1 && (f.detected || p.detected))
    );

    container.innerHTML = `
      <section class="plate-card ${f.isBlinking ? 'plate-card--alert' : ''}">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 01</span>
          <span class="plate-title">Ocular Blink Mechanics</span>
          <span class="plate-status ${f.isBlinking ? 'is-active' : ''}">${
            f.isBlinking ? 'BLINK' : f.detected ? 'LOCKED' : 'IDLE'
          }</span>
        </header>
        <div class="tex-block">${earFormula}</div>
        <div class="ear-meter" aria-label="Eye aspect ratio gauge">
          <div class="ear-meter__threshold" style="left: 50%"></div>
          <div class="ear-meter__fill" style="width: ${earPercent.toFixed(1)}%"></div>
        </div>
        <div class="stat-row">
          <div><span class="stat-label">TOTAL BLINKS</span><span class="stat-val">${f.blinkCount}</span></div>
          <div><span class="stat-label">RATE / MIN</span><span class="stat-val">${f.blinksPerMinute}</span></div>
          <div><span class="stat-label">Δt INTERVAL</span><span class="stat-val">${
            f.lastInterBlinkSec !== null ? `${f.lastInterBlinkSec.toFixed(2)}s` : '—'
          }</span></div>
        </div>
      </section>

      <section class="plate-card ${m.isTongueOut ? 'plate-card--alert' : ''}">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 02</span>
          <span class="plate-title">Oral &amp; Tongue Kinematics</span>
          <span class="plate-status ${m.isTongueOut ? 'is-active' : m.isMouthOpen ? 'is-celadon' : ''}">${
            m.isTongueOut ? 'TONGUE OUT' : m.isMouthOpen ? 'OPEN' : 'CLOSED'
          }</span>
        </header>
        <div class="tex-block">${oralFormula}</div>
        <div class="stat-row">
          <div><span class="stat-label">JAW OPEN</span><span class="stat-val">${(m.jawOpen * 100).toFixed(0)}%</span></div>
          <div><span class="stat-label">TONGUE EVENTS</span><span class="stat-val">${m.tongueCount}</span></div>
          <div><span class="stat-label">CURVE</span><span class="stat-val">${m.isTongueOut ? 'PARABOLIC' : 'LINEAR'}</span></div>
        </div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 03</span>
          <span class="plate-title">Arm &amp; Hand Kinematics</span>
          <span class="plate-status ${h || p.detected ? 'is-celadon' : ''}">${
            h ? h.handedness.toUpperCase() : p.detected ? 'ARMS' : 'IDLE'
          }</span>
        </header>
        <div class="tex-block">${armFormula}</div>
        <div class="tex-block tex-block--sub">${handVelFormula}</div>
        <div class="tex-block tex-block--sub">${jointFormula}</div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 04</span>
          <span class="plate-title">3D Head Pose &amp; Golden Proportion</span>
          <span class="plate-status">${f.detected ? 'SO(3)' : 'IDLE'}</span>
        </header>
        <div class="tex-block">${eulerFormula}</div>
        <div class="stat-row">
          <div><span class="stat-label">MEASURED H/W</span><span class="stat-val">${
            f.detected ? f.goldenRatioScore.toFixed(3) : '—'
          }</span></div>
          <div><span class="stat-label">TARGET φ</span><span class="stat-val">${PHI.toFixed(3)}</span></div>
          <div><span class="stat-label">|Δφ|</span><span class="stat-val">${
            f.detected ? f.goldenRatioDelta.toFixed(3) : '—'
          }</span></div>
        </div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 05</span>
          <span class="plate-title">Entity Census &amp; Proportions</span>
          <span class="plate-status is-celadon">${
            frame.counts.humans + frame.counts.objects + frame.counts.animals
          } TOTAL</span>
        </header>
        <div class="stat-row">
          <div><span class="stat-label">HUMANS</span><span class="stat-val">${frame.counts.humans}</span></div>
          <div><span class="stat-label">OBJECTS</span><span class="stat-val">${frame.counts.objects}</span></div>
          <div><span class="stat-label">ANIMALS</span><span class="stat-val">${frame.counts.animals}</span></div>
        </div>
        ${
          nonPrimaryEntities.length > 0
            ? `<div class="object-list" style="margin-top:10px">
                ${nonPrimaryEntities
                  .map((e) => {
                    const rw = e.box.w * frame.videoAspect;
                    const rh = e.box.h;
                    const ratio = Math.max(rw, rh) / Math.max(1e-4, Math.min(rw, rh));
                    return `<div class="object-row"><span>${e.displayName}</span><span class="object-row__pat">r = ${ratio.toFixed(
                      2
                    )} (Δφ ${Math.abs(ratio - PHI).toFixed(2)})</span></div>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
      </section>
    `;
  }

  private renderGeometryTab(container: HTMLElement, frame: TelemetryFrame): void {
    const nonPrimary = frame.entities.filter(
      (e) => !(e.category === 'human' && e.index === 1 && (frame.face.detected || frame.pose.detected))
    );
    const totalNodes =
      (frame.face.detected ? 1 : 0) + frame.hands.length + nonPrimary.length;
    const mstEdges = Math.max(0, totalNodes - 1);

    const phylloTex = renderTex(
      `r_n = c\\sqrt{n},\\quad \\theta_n = n \\cdot 137.508^{\\circ}`
    );
    const mstTex = renderTex(
      `\\mathcal{T}^* = \\arg\\min_{T} \\sum_{(u,v)\\in T} \\|x_u - x_v\\|_2`
    );

    const rows: string[] = [];
    if (frame.face.detected || frame.pose.detected) {
      rows.push(
        `<div class="object-row"><span>HUMAN 1</span><span class="object-row__pat">Biometric Neck · Infinity Triangles</span></div>`
      );
    }
    for (const e of nonPrimary) {
      rows.push(
        `<div class="object-row"><span>${e.displayName}</span><span class="object-row__pat">${
          PATTERN_LABELS[e.pattern] ?? e.pattern
        }</span></div>`
      );
    }

    container.innerHTML = `
      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 01</span>
          <span class="plate-title">Scene Entity Patterns</span>
          <span class="plate-status is-celadon">${
            frame.counts.humans + frame.counts.objects + frame.counts.animals
          } LOCKED</span>
        </header>
        <div class="stat-row" style="margin-bottom:10px">
          <div><span class="stat-label">HUMANS</span><span class="stat-val">${frame.counts.humans}</span></div>
          <div><span class="stat-label">OBJECTS</span><span class="stat-val">${frame.counts.objects}</span></div>
          <div><span class="stat-label">ANIMALS</span><span class="stat-val">${frame.counts.animals}</span></div>
        </div>
        <div class="object-list">${
          rows.length > 0
            ? rows.join('')
            : '<p class="plate-caption">Step into frame or hold an object to project its geometric pattern.</p>'
        }</div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 02</span>
          <span class="plate-title">Harmonic Constellation (MST)</span>
          <span class="plate-status">${mstEdges} CHORDS</span>
        </header>
        <div class="tex-block">${mstTex}</div>
        <p class="plate-caption">Connects HUMAN 1, hands, and all OBJECT / ANIMAL entities with the minimal non-crossing spanning tree.</p>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 03</span>
          <span class="plate-title">Natural Phyllotaxis &amp; Golden Ratio</span>
        </header>
        <div class="tex-block">${phylloTex}</div>
      </section>
    `;
  }

  private renderPlaygroundTab(
    container: HTMLElement,
    frame: TelemetryFrame,
    state: AppState,
    lissajous: { a: number; b: number; delta: number },
    rose: { n: number; d: number }
  ): void {
    const p = state.playground;
    const isSketch = p.sketchMode !== 'off';

    let primaryTitle = 'Parametric Lissajous Harmonics';
    let badgeText = p.mode.toUpperCase();
    let badgeClass = 'is-active';
    let primaryTex = renderTex(
      `x(t) = A\\sin(${lissajous.a}t + ${lissajous.delta.toFixed(2)}),\\quad y(t) = B\\sin(${
        lissajous.b
      }t)`
    );
    let instruction =
      'Pinch thumb & index to vary frequency a. Raise or lower your hand to change b. Blink to step phase δ.';

    if (isSketch) {
      const mCount = p.sketchStrokeCount;
      primaryTitle =
        p.sketchMode === 'multi'
          ? 'Multi-Stroke Fourier Air-Sketch'
          : 'Single-Stroke Fourier Air-Sketch';
      badgeText = p.sketchPlaying ? 'FOURIER ON' : p.isDrawingStroke ? 'DRAWING' : 'READY';
      badgeClass = p.sketchPlaying || p.isDrawingStroke ? 'is-active' : 'is-celadon';
      primaryTex = renderTex(
        `X_k^{(m)} = \\frac{1}{N_m}\\sum_{n=0}^{N_m-1} z_n^{(m)}\\,e^{-i\\frac{2\\pi}{N_m}kn},\\quad M=${mCount},\\; K=${p.epicycleHarmonics}`
      );
      instruction =
        p.sketchMode === 'multi'
          ? 'Pinch thumb & index to draw each stroke (letters, words, or shapes), releasing between strokes. Hold your index finger on the live ▶ START FOURIER button on the camera to run epicycles, or ■ STOP FOURIER to edit.'
          : 'Pinch thumb & index to draw a single continuous shape in mid-air. Hold your index finger on the live ▶ START FOURIER button on the camera to reconstruct it with rotating epicycles.';
    } else if (p.mode === 'rose') {
      primaryTitle = 'Rhodonea Polar Curve';
      primaryTex = renderTex(
        `r(\\theta) = \\cos\\!\\left(\\frac{${rose.n}}{${rose.d}}\\,\\theta\\right)`
      );
      instruction =
        'Pinch distance sets numerator n; hand height sets denominator d. Blink to shift symmetry.';
    } else if (p.mode === 'epicycles') {
      primaryTitle = 'Complex Discrete Fourier Epicycles';
      primaryTex = renderTex(
        `X_k = \\frac{1}{N}\\sum_{n=0}^{N-1} z_n\\,e^{-i\\frac{2\\pi}{N}kn},\\quad K=${p.epicycleHarmonics}`
      );
      instruction =
        'Preset complex Fourier epicycles. Toggle Single Stroke or Multi Stroke above to draw your own shapes in mid-air.';
    }

    container.innerHTML = `
      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">LAB. 01</span>
          <span class="plate-title">${primaryTitle}</span>
          <span class="plate-status ${badgeClass}">${badgeText}</span>
        </header>
        <div class="tex-block">${primaryTex}</div>
        <p class="plate-caption">${instruction}</p>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">LAB. 02</span>
          <span class="plate-title">${isSketch ? 'Spatial Sketch Telemetry' : 'Live Gesture Couplings'}</span>
        </header>
        ${
          isSketch
            ? `<div class="stat-row">
                <div><span class="stat-label">STROKES (M)</span><span class="stat-val">${p.sketchStrokeCount}</span></div>
                <div><span class="stat-label">HARMONICS (K)</span><span class="stat-val">${p.epicycleHarmonics}</span></div>
                <div><span class="stat-label">FOURIER</span><span class="stat-val">${
                  p.sketchPlaying ? 'PLAYING' : p.isDrawingStroke ? 'DRAWING' : 'PAUSED'
                }</span></div>
              </div>`
            : `<div class="stat-row">
                <div><span class="stat-label">HANDS ACTIVE</span><span class="stat-val">${frame.hands.length}</span></div>
                <div><span class="stat-label">BLINK STEP</span><span class="stat-val">${p.blinkPhaseStep}</span></div>
                <div><span class="stat-label">MODE</span><span class="stat-val">${p.mode.toUpperCase()}</span></div>
              </div>`
        }
      </section>
    `;
  }
}

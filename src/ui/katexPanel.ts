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

export class KatexInspector {
  private lastRenderMs = 0;
  private readonly intervalMs = 100; // 10 Hz live equation refresh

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
      this.renderGeometryTab(container, frame, state);
    } else {
      this.renderPlaygroundTab(container, frame, state, lissajous, rose);
    }
  }

  private renderEquationsTab(container: HTMLElement, frame: TelemetryFrame): void {
    const f = frame.face;
    const h = frame.hands[0];

    const earFormula = renderTex(
      `\\text{EAR} = \\frac{\\|p_2 - p_6\\| + \\|p_3 - p_5\\|}{2\\|p_1 - p_4\\|} = ${
        f.detected ? f.earAvg.toFixed(3) : '\\text{—}'
      }`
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
          `\\theta = \\arccos\\!\\left(\\frac{\\vec{u}\\cdot\\vec{v}}{\\|\\vec{u}\\|\\|\\vec{v}\\|}\\right) = ${h.indexJointAngleDeg.toFixed(
            1
          )}^{\\circ}`
        )
      : renderTex(
          `\\theta = \\arccos\\!\\left(\\frac{\\vec{u}\\cdot\\vec{v}}{\\|\\vec{u}\\|\\|\\vec{v}\\|}\\right)`
        );

    const pinchFormula = h
      ? renderTex(
          `d_{\\text{pinch}} = \\sqrt{\\Delta x^2 + \\Delta y^2 + \\Delta z^2} = ${h.pinchDistance.toFixed(
            3
          )}`
        )
      : renderTex(`d_{\\text{pinch}} = \\sqrt{\\Delta x^2 + \\Delta y^2 + \\Delta z^2}`);

    const eulerFormula = f.detected
      ? renderTex(
          `(\\alpha, \\beta, \\gamma) = (${f.pitchDeg.toFixed(1)}^{\\circ},\\; ${f.yawDeg.toFixed(
            1
          )}^{\\circ},\\; ${f.rollDeg.toFixed(1)}^{\\circ})`
        )
      : renderTex(`(\\alpha, \\beta, \\gamma) = \\text{Euler}(R_{3\\times 3})`);

    const motionFormula = renderTex(
      `E_k \\propto \\sum_{i,j} \\|\\vec{v}_{ij}\\|^2 = ${frame.motion.kineticEnergy.toFixed(
        1
      )}\\quad (\\angle ${frame.motion.dominantAngleDeg.toFixed(0)}^{\\circ})`
    );

    const earPercent = Math.min(100, Math.max(0, (f.earAvg / 0.42) * 100));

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

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 02</span>
          <span class="plate-title">Hand Kinematics &amp; Vector Angles</span>
          <span class="plate-status ${h ? 'is-celadon' : ''}">${
            h ? h.handedness.toUpperCase() : 'NO HAND'
          }</span>
        </header>
        <div class="tex-block">${handVelFormula}</div>
        <div class="tex-block tex-block--sub">${jointFormula}</div>
        <div class="tex-block tex-block--sub">${pinchFormula}</div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">EQ. 03</span>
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
          <span class="plate-index">EQ. 04</span>
          <span class="plate-title">Optical Flow Kinetic Field</span>
          <span class="plate-status">${frame.motion.activeCells} CELLS</span>
        </header>
        <div class="tex-block">${motionFormula}</div>
      </section>
    `;
  }

  private renderGeometryTab(
    container: HTMLElement,
    frame: TelemetryFrame,
    state: AppState
  ): void {
    const vertexCount =
      (frame.face.detected ? 61 : 0) + frame.hands.length * 21;

    const delaunayTex = renderTex(
      `\\forall\\, T \\in \\mathcal{D}(P),\\quad \\text{circ}(T) \\cap P = \\emptyset`
    );
    const voronoiTex = renderTex(
      `V(p_i) = \\{x \\in \\mathbb{R}^2 : \\|x - p_i\\| \\le \\|x - p_j\\|\\}`
    );
    const phiTex = renderTex(
      `\\varphi = \\frac{1 + \\sqrt{5}}{2} \\approx 1.618034,\\quad r(\\theta) = a\\,e^{b\\theta}`
    );

    const activeNames = Object.entries(state.geometryLayers)
      .filter(([, v]) => v)
      .map(([k]) => k.toUpperCase())
      .join(' · ');

    container.innerHTML = `
      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 01</span>
          <span class="plate-title">Active Manifold Telemetry</span>
          <span class="plate-status is-celadon">${vertexCount} VERTICES</span>
        </header>
        <div class="stat-row">
          <div><span class="stat-label">FACE MESH</span><span class="stat-val">${
            frame.face.detected ? '61 STRUCTURAL' : '—'
          }</span></div>
          <div><span class="stat-label">HAND NODES</span><span class="stat-val">${
            frame.hands.length * 21
          }</span></div>
          <div><span class="stat-label">FLOW VECTORS</span><span class="stat-val">${
            frame.motion.vectors.length
          }</span></div>
        </div>
        <p class="plate-caption">Active layers: ${activeNames || 'NONE'}</p>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 02</span>
          <span class="plate-title">Delaunay Empty-Circle Condition</span>
        </header>
        <div class="tex-block">${delaunayTex}</div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 03</span>
          <span class="plate-title">Dual Voronoi Tessellation</span>
        </header>
        <div class="tex-block">${voronoiTex}</div>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">GEO. 04</span>
          <span class="plate-title">Logarithmic Golden Spiral</span>
        </header>
        <div class="tex-block">${phiTex}</div>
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
    const mode = state.playground.mode;

    let primaryTitle = 'Parametric Lissajous Harmonics';
    let primaryTex = renderTex(
      `x(t) = A\\sin(${lissajous.a}t + ${lissajous.delta.toFixed(2)}),\\quad y(t) = B\\sin(${
        lissajous.b
      }t)`
    );
    let instruction =
      'Pinch thumb & index to vary frequency a. Raise or lower your hand to change b. Blink to step phase δ.';

    if (mode === 'rose') {
      primaryTitle = 'Rhodonea Polar Curve';
      primaryTex = renderTex(
        `r(\\theta) = \\cos\\!\\left(\\frac{${rose.n}}{${rose.d}}\\,\\theta\\right)`
      );
      instruction =
        'Pinch distance sets numerator n; hand height sets denominator d. Blink to shift symmetry.';
    } else if (mode === 'epicycles') {
      primaryTitle = 'Complex Discrete Fourier Epicycles';
      primaryTex = renderTex(
        `X_k = \\frac{1}{N}\\sum_{n=0}^{N-1} z_n\\,e^{-i\\frac{2\\pi}{N}kn},\\quad K=${state.playground.epicycleHarmonics}`
      );
      instruction =
        'Pinch your index finger and thumb together to draw any closed shape in the air, then release to watch rotating circles reconstruct your stroke.';
    }

    container.innerHTML = `
      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">LAB. 01</span>
          <span class="plate-title">${primaryTitle}</span>
          <span class="plate-status is-active">${mode.toUpperCase()}</span>
        </header>
        <div class="tex-block">${primaryTex}</div>
        <p class="plate-caption">${instruction}</p>
      </section>

      <section class="plate-card">
        <header class="plate-card__head">
          <span class="plate-index">LAB. 02</span>
          <span class="plate-title">Live Gesture Couplings</span>
        </header>
        <div class="stat-row">
          <div><span class="stat-label">HANDS ACTIVE</span><span class="stat-val">${
            frame.hands.length
          }</span></div>
          <div><span class="stat-label">BLINK STEP</span><span class="stat-val">${
            state.playground.blinkPhaseStep
          }</span></div>
          <div><span class="stat-label">DRAW STATE</span><span class="stat-val">${
            state.playground.isDrawingStroke ? 'RECORDING' : 'LIVE'
          }</span></div>
        </div>
      </section>
    `;
  }
}

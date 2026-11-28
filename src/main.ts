import './styles/main.css';
import type { AppState, PlaygroundMode, SketchMode, TabId, TelemetryFrame } from './types';
import { VisionTracker } from './vision/tracker';
import { OpticalFlowEstimator } from './vision/opticalFlow';
import { MetricsEngine } from './math/metrics';
import { CanvasRenderer } from './render/canvasRenderer';
import { KatexInspector } from './ui/katexPanel';
import { SidebarMathVisuals } from './ui/sidebarVisuals';
import {
  OpticalCanvasRecorder,
  type RecordingResolution,
} from './ui/recorder';
import {
  detectHardwareProfile,
  getDefaultHeavyFeatures,
  type HardwareProfile,
  type HeavyFeatureFlags,
} from './vision/hardwareProfile';

const state: AppState = {
  activeTab: 'equations',
  cameraOpacity: 0.78,
  pureGeometry: false,
  showGrid: true,
  mirrorVideo: true,
  geometryLayers: {
    faceWeb: true,
    bodyPatterns: true,
    objectPatterns: true,
    constellation: true,
    goldenSpiral: true,
    handTrails: true,
  },
  playground: {
    mode: 'lissajous',
    sketchMode: 'off',
    sketchPlaying: false,
    sketchStrokeCount: 0,
    sketchColor: '#EFECE4',
    eraserActive: false,
    blinkPulsesEnabled: true,
    epicycleHarmonics: 96,
    isDrawingStroke: false,
    strokePoints: [],
    blinkPhaseStep: 0,
  },
};

let hardwareProfile: HardwareProfile = {
  tier: 'full',
  cores: navigator.hardwareConcurrency || 8,
  isSoftwareRenderer: false,
  isCpuDelegate: false,
};
let heavyFeatures: HeavyFeatureFlags = {
  pose: true,
  bodyMask: true,
  entityCensus: true,
};

const tracker = new VisionTracker();
const opticalFlow = new OpticalFlowEstimator();
const metrics = new MetricsEngine();
const renderer = new CanvasRenderer();
const inspector = new KatexInspector();
const sidebarVisuals = new SidebarMathVisuals();
const recorder = new OpticalCanvasRecorder();

function formatCameraError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Camera permission was denied. Allow camera access in your browser settings and try again.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'No camera was detected on this device. Connect a webcam and try again.';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Camera is currently in use by another application (such as Zoom, Meet, or OBS). Close it and retry.';
    }
    if (err.name === 'OverconstrainedError') {
      return 'Requested camera resolution is unsupported by this webcam.';
    }
  }
  return err instanceof Error ? err.message : 'Unable to initialize camera or vision models.';
}

async function openCameraStream(deviceId?: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera API unavailable. Open Axioma over localhost or HTTPS.');
  }

  // Native 720p default keeps MediaPipe zero-copy and 60 FPS on every machine;
  // falls back smoothly to generic constraints on older VGA/USB/virtual webcams.
  const constraintFallbacks: MediaStreamConstraints[] = deviceId
    ? [
        { video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: { deviceId: { exact: deviceId } }, audio: false },
      ]
    : [
        { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: true, audio: false },
      ];

  let lastErr: unknown;
  for (const constraints of constraintFallbacks) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' ||
          err.name === 'PermissionDeniedError' ||
          err.name === 'NotReadableError')
      ) {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error('Unable to open camera stream.');
}

function mountLayout() {
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app mount point');

  root.innerHTML = `
    <header class="instrument-bar">
      <div class="brand">
        <svg class="brand__logo" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
          <circle cx="14" cy="14" r="11.5" fill="none" stroke="rgba(17, 17, 17, 0.28)" stroke-width="0.9"/>
          <line x1="14" y1="1.5" x2="14" y2="3.8" stroke="rgba(17, 17, 17, 0.55)" stroke-width="0.9"/>
          <line x1="14" y1="24.2" x2="14" y2="26.5" stroke="rgba(17, 17, 17, 0.55)" stroke-width="0.9"/>
          <line x1="1.5" y1="14" x2="3.8" y2="14" stroke="rgba(17, 17, 17, 0.55)" stroke-width="0.9"/>
          <line x1="24.2" y1="14" x2="26.5" y2="14" stroke="rgba(17, 17, 17, 0.55)" stroke-width="0.9"/>
          <path d="M14 5.8 L20.4 20.6 M14 5.8 L7.6 20.6" fill="none" stroke="#111111" stroke-width="1.45" stroke-linecap="round"/>
          <path d="M8.6 16.8 Q14 12.2 19.4 16.8" fill="none" stroke="rgba(17, 17, 17, 0.55)" stroke-width="1.15" stroke-linecap="round"/>
          <circle cx="14" cy="5.8" r="1.7" fill="#D4381A"/>
          <circle cx="14" cy="14.6" r="1.25" fill="#111111"/>
        </svg>
        <span class="brand__name">Axioma</span>
        <span class="brand__subtitle">Spatial Mathematics Observatory</span>
      </div>

      <nav class="tab-rail" aria-label="Observatory modes">
        <button class="tab-btn is-active" data-tab="equations">Equations</button>
        <button class="tab-btn" data-tab="geometry">Geometry</button>
        <button class="tab-btn" data-tab="playground">Playground</button>
      </nav>

      <div class="optical-controls">
        <select id="camera-select" class="precision-select is-hidden" aria-label="Select camera" title="Switch camera"></select>

        <div class="slider-group">
          <label class="control-label" for="opacity-slider">Feed</label>
          <input
            id="opacity-slider"
            class="precision-slider"
            type="range"
            min="0"
            max="100"
            value="78"
          />
          <span id="opacity-val" class="control-value">78%</span>
        </div>

        <button id="pure-toggle" class="toggle-switch" type="button" aria-pressed="false" title="Toggle Pure Geometry (B)">
          <span class="toggle-switch__dot"></span>
          Pure Geometry
        </button>

        <div class="capture-group" aria-label="Video recording controls">
          <span class="record-indicator-icon" aria-hidden="true">
            <svg viewBox="0 0 20 14" width="16" height="12" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square" stroke-linejoin="miter">
              <rect x="1" y="1.5" width="12" height="11" />
              <polygon points="13,5 19,2 19,12 13,9" />
            </svg>
          </span>
          <div class="record-cluster">
            <button id="record-btn" class="record-btn" type="button" title="Record video (R)" disabled>
              <span class="record-btn__dot" aria-hidden="true"></span>
              <span id="record-label">Rec</span>
            </button>
            <select id="record-res" class="record-res" aria-label="Recording resolution" title="Export video resolution">
              <option value="720p">720p</option>
              <option value="1080p" selected>1080p</option>
              <option value="1440p">1440p</option>
              <option value="4k">4K</option>
            </select>
          </div>
          <div id="record-review" class="record-review is-hidden">
            <button id="record-download-btn" class="record-review__save" type="button" title="Download recorded video">Download</button>
            <button id="record-discard-btn" class="record-review__discard" type="button" title="Discard recording" aria-label="Discard recording">×</button>
          </div>
        </div>
      </div>
    </header>

    <main class="workspace">
      <section class="viewport-stage">
        <video id="camera-video" playsinline muted></video>
        <canvas id="optical-canvas"></canvas>

        <div id="calibration-gate" class="calibration-gate">
          <div class="calibration-plate">
            <div class="calibration-plate__eyebrow">ON-DEVICE OPTICAL OBSERVATORY · ZERO CLOUD</div>
            <h1 class="calibration-plate__title">Observe the mathematics of your own motion.</h1>
            <p class="calibration-plate__desc">
              Axioma requests your camera solely for local WebAssembly &amp; WebGL inference.
              Humans, objects, animals, expressions, and geometry are analyzed 100% locally.
            </p>
            <button id="init-camera-btn" class="shutter-trigger" type="button">
              <span class="shutter-trigger__corner shutter-trigger__corner--tl" aria-hidden="true"></span>
              <span class="shutter-trigger__corner shutter-trigger__corner--tr" aria-hidden="true"></span>
              <span class="shutter-trigger__corner shutter-trigger__corner--bl" aria-hidden="true"></span>
              <span class="shutter-trigger__corner shutter-trigger__corner--br" aria-hidden="true"></span>
              <span class="shutter-trigger__iris" aria-hidden="true">
                <svg class="shutter-iris-svg" viewBox="0 0 32 32" width="24" height="24">
                  <circle class="shutter-iris-ring" cx="16" cy="16" r="13.5" fill="none" stroke="currentColor" stroke-opacity="0.28" stroke-width="0.9"/>
                  <g class="shutter-iris-blades" stroke="currentColor" stroke-width="1.05" stroke-linecap="round">
                    <line x1="16" y1="4" x2="21.5" y2="13.2"/>
                    <line x1="26.4" y1="10" x2="18.8" y2="18.8"/>
                    <line x1="26.4" y1="22" x2="13.2" y2="18.8"/>
                    <line x1="16" y1="28" x2="10.5" y2="18.8"/>
                    <line x1="5.6" y1="22" x2="13.2" y2="13.2"/>
                    <line x1="5.6" y1="10" x2="18.8" y2="13.2"/>
                  </g>
                  <circle class="shutter-iris-core" cx="16" cy="16" r="2.1"/>
                </svg>
              </span>
              <span class="shutter-trigger__label">Initialize Optical Sensor</span>
            </button>
            <div id="calibration-status" class="calibration-status"></div>
          </div>
        </div>
      </section>

      <button id="sidebar-rail-toggle" class="sidebar-rail-toggle" type="button" title="Hide sidebar" aria-label="Toggle sidebar">›</button>

      <aside class="inspector-sheet">
        <div id="inspector-subbar" class="inspector-subbar"></div>
        <div id="inspector-scroll" class="inspector-scroll"></div>
      </aside>
    </main>
  `;

  return {
    workspace: root.querySelector('.workspace') as HTMLElement,
    sidebarToggle: root.querySelector('#sidebar-rail-toggle') as HTMLButtonElement,
    video: root.querySelector('#camera-video') as HTMLVideoElement,
    canvas: root.querySelector('#optical-canvas') as HTMLCanvasElement,
    gate: root.querySelector('#calibration-gate') as HTMLElement,
    initBtn: root.querySelector('#init-camera-btn') as HTMLButtonElement,
    statusEl: root.querySelector('#calibration-status') as HTMLElement,
    subbar: root.querySelector('#inspector-subbar') as HTMLElement,
    inspectorScroll: root.querySelector('#inspector-scroll') as HTMLElement,
    opacitySlider: root.querySelector('#opacity-slider') as HTMLInputElement,
    opacityVal: root.querySelector('#opacity-val') as HTMLElement,
    pureToggle: root.querySelector('#pure-toggle') as HTMLButtonElement,
    cameraSelect: root.querySelector('#camera-select') as HTMLSelectElement,
    recordBtn: root.querySelector('#record-btn') as HTMLButtonElement,
    recordLabel: root.querySelector('#record-label') as HTMLElement,
    recordRes: root.querySelector('#record-res') as HTMLSelectElement,
    recordReview: root.querySelector('#record-review') as HTMLElement,
    recordDownloadBtn: root.querySelector('#record-download-btn') as HTMLButtonElement,
    recordDiscardBtn: root.querySelector('#record-discard-btn') as HTMLButtonElement,
    tabButtons: root.querySelectorAll('.tab-btn') as NodeListOf<HTMLButtonElement>,
  };
}

function renderSubbar(subbar: HTMLElement): void {
  const isLite = hardwareProfile.tier === 'lite';

  if (state.activeTab === 'equations') {
    subbar.innerHTML = `
      <button class="chip-toggle ${state.showGrid ? 'is-on' : ''}" data-action="toggle-grid">Drafting Grid</button>
      <button class="chip-toggle" data-action="reset-blinks">Reset Counters</button>
      ${
        isLite
          ? `<button class="chip-toggle ${heavyFeatures.pose ? 'is-on' : ''}" data-heavy="pose" title="Enable upper-body & arm pose engine">Full Pose</button>
             <button class="chip-toggle ${heavyFeatures.entityCensus ? 'is-on' : ''}" data-heavy="entityCensus" title="Enable neural object & animal census">Entity Census</button>`
          : ''
      }
    `;
  } else if (state.activeTab === 'geometry') {
    const g = state.geometryLayers;
    subbar.innerHTML = `
      <button class="chip-toggle chip-toggle--accent ${g.faceWeb ? 'is-on' : ''}" data-geo="faceWeb">Face Web</button>
      <button class="chip-toggle chip-toggle--accent ${g.bodyPatterns ? 'is-on' : ''}" data-geo="bodyPatterns">Body Patterns</button>
      <button class="chip-toggle chip-toggle--accent ${g.objectPatterns ? 'is-on' : ''}" data-geo="objectPatterns">Entity Patterns</button>
      <button class="chip-toggle chip-toggle--accent ${g.constellation ? 'is-on' : ''}" data-geo="constellation">Constellation</button>
      <button class="chip-toggle chip-toggle--accent ${g.goldenSpiral ? 'is-on' : ''}" data-geo="goldenSpiral">Golden Spiral φ</button>
      <button class="chip-toggle ${g.handTrails ? 'is-on' : ''}" data-geo="handTrails">Trails</button>
      ${
        isLite
          ? `<button class="chip-toggle ${heavyFeatures.pose ? 'is-on' : ''}" data-heavy="pose" title="Enable upper-body & arm pose engine">Full Pose</button>
             <button class="chip-toggle ${heavyFeatures.bodyMask ? 'is-on' : ''}" data-heavy="bodyMask" title="Enable pixel-accurate body silhouette mask">Body Mask</button>`
          : ''
      }
    `;
  } else {
    const p = state.playground;
    const isSketch = p.sketchMode !== 'off';
    const inkColors = [
      { hex: '#EFECE4', name: 'Archival Ivory' },
      { hex: '#C8A25A', name: 'Drafting Ochre' },
      { hex: '#D94E2A', name: 'Vermilion Carmine' },
      { hex: '#5C9B8A', name: 'Mineral Celadon' },
      { hex: '#5B8FD9', name: 'Blueprint Cobalt' },
      { hex: '#D47A92', name: 'Botanical Rose' },
    ];
    subbar.innerHTML = `
      <button class="chip-toggle chip-toggle--accent ${!isSketch && p.mode === 'lissajous' ? 'is-on' : ''}" data-mode="lissajous">Lissajous</button>
      <button class="chip-toggle chip-toggle--accent ${!isSketch && p.mode === 'rose' ? 'is-on' : ''}" data-mode="rose">Rhodonea Rose</button>
      <button class="chip-toggle chip-toggle--accent ${p.sketchMode === 'single' ? 'is-on' : ''}" data-sketch="single">Single Stroke</button>
      <button class="chip-toggle chip-toggle--accent ${p.sketchMode === 'multi' ? 'is-on' : ''}" data-sketch="multi">Multi Stroke</button>
      ${
        isSketch
          ? `<div class="ink-palette" role="group" aria-label="Pencil ink colors">
               <span class="ink-palette__label">Ink</span>
               ${inkColors
                 .map(
                   (c) =>
                     `<button class="ink-swatch ${p.sketchColor.toUpperCase() === c.hex.toUpperCase() && !p.eraserActive ? 'is-selected' : ''}" data-color="${c.hex}" title="${c.name}" style="background:${c.hex}"></button>`
                 )
                 .join('')}
               <label class="ink-custom ${!inkColors.some((c) => c.hex.toUpperCase() === p.sketchColor.toUpperCase()) && !p.eraserActive ? 'is-selected' : ''}" title="Open full color plate">
                 <input type="color" class="ink-custom__input" value="${p.sketchColor}" aria-label="Choose custom pencil color" />
                 <span class="ink-custom__dot" style="background:${p.sketchColor}"></span>
                 <span class="ink-custom__hex">${p.sketchColor.toUpperCase()}</span>
               </label>
             </div>`
          : ''
      }
      ${
        p.sketchMode === 'multi'
          ? `<button class="chip-toggle chip-toggle--danger ${p.eraserActive ? 'is-on' : ''}" data-action="toggle-eraser">Eraser</button>
             <button class="chip-toggle ${p.sketchPlaying ? 'is-on' : ''}" data-action="toggle-fourier">${p.sketchPlaying ? 'Stop Fourier' : 'Start Fourier'}</button>
             <button class="chip-toggle" data-action="clear-epicycles">Clear</button>`
          : isSketch
            ? `<button class="chip-toggle" data-action="clear-epicycles">Clear</button>`
            : ''
      }
    `;
  }
}

function bootstrap(): void {
  const ui = mountLayout();
  tracker.prewarm();
  inspector.attachCanvases(
    sidebarVisuals.earCanvas,
    sidebarVisuals.geometryCanvas,
    sidebarVisuals.playgroundCanvas
  );
  renderSubbar(ui.subbar);

  let activeStream: MediaStream | null = null;
  let running = false;
  let rafId = 0;
  let lastRecordElapsed = '';

  const stopActiveStream = () => {
    activeStream?.getTracks().forEach((t) => t.stop());
    activeStream = null;
  };

  // Silent multi-camera selector: only shown if the machine has >1 webcam
  const populateCameraList = async (selectedId?: string) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      if (cams.length <= 1) {
        ui.cameraSelect.classList.add('is-hidden');
        return;
      }
      ui.cameraSelect.replaceChildren();
      cams.forEach((cam, idx) => {
        const cleanLabel = (cam.label || `Camera ${idx + 1}`).replace(
          /\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi,
          ''
        );
        const shortLabel = cleanLabel.length > 22 ? `${cleanLabel.slice(0, 21)}…` : cleanLabel;
        const opt = document.createElement('option');
        opt.value = cam.deviceId;
        opt.textContent = shortLabel;
        if (cam.deviceId === selectedId) opt.selected = true;
        ui.cameraSelect.appendChild(opt);
      });
      ui.cameraSelect.classList.remove('is-hidden');
    } catch {
      ui.cameraSelect.classList.add('is-hidden');
    }
  };

  ui.cameraSelect.addEventListener('change', async () => {
    const nextId = ui.cameraSelect.value;
    if (!nextId) return;
    try {
      const nextStream = await openCameraStream(nextId);
      stopActiveStream();
      activeStream = nextStream;
      ui.video.srcObject = nextStream;
      await ui.video.play();
    } catch {
      // Keep previous stream if switching fails
    }
  });

  // 720p -> 4K Video Recording (instant 1-click stop, explicit Download/Discard confirmation)
  const syncRecordUi = () => {
    const isRec = recorder.isRecording;
    const isFin = recorder.isFinalizing;
    const pending = recorder.pendingRecording;
    ui.recordBtn.classList.toggle('is-recording', isRec);
    ui.recordBtn.disabled = !running || !recorder.isSupported || isFin;
    ui.recordRes.disabled = isRec || isFin;
    if (isFin) {
      ui.recordLabel.textContent = 'Ending…';
      lastRecordElapsed = '';
    } else if (!isRec) {
      ui.recordLabel.textContent = 'Rec';
      lastRecordElapsed = '';
    } else {
      ui.recordLabel.textContent = '00:00';
      lastRecordElapsed = '00:00';
    }
    if (pending && !isRec && !isFin) {
      ui.recordDownloadBtn.textContent = `Download (${pending.sizeMb} MB)`;
      ui.recordReview.classList.remove('is-hidden');
    } else {
      ui.recordReview.classList.add('is-hidden');
    }
  };

  ui.recordBtn.addEventListener('click', () => {
    if (!running || recorder.isFinalizing) return;
    if (recorder.isRecording) {
      recorder.stop();
      syncRecordUi();
      return;
    }
    const res = ui.recordRes.value as RecordingResolution;
    const started = recorder.start(ui.canvas, res, () => {
      syncRecordUi();
    });
    if (started) {
      syncRecordUi();
    }
  });

  ui.recordDownloadBtn.addEventListener('click', () => {
    recorder.downloadPending();
    syncRecordUi();
  });

  ui.recordDiscardBtn.addEventListener('click', () => {
    recorder.discardPending();
    syncRecordUi();
  });

  let sidebarHidden = false;
  ui.sidebarToggle.addEventListener('click', () => {
    sidebarHidden = !sidebarHidden;
    ui.workspace.classList.toggle('is-sidebar-hidden', sidebarHidden);
    ui.sidebarToggle.textContent = sidebarHidden ? '‹' : '›';
    ui.sidebarToggle.title = sidebarHidden ? 'Show sidebar' : 'Hide sidebar';
  });

  ui.tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.tab as TabId;
      state.activeTab = next;
      ui.tabButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
      renderSubbar(ui.subbar);
    });
  });

  ui.opacitySlider.addEventListener('input', () => {
    const v = Number(ui.opacitySlider.value);
    state.cameraOpacity = v / 100;
    ui.opacityVal.textContent = `${v}%`;
  });

  ui.pureToggle.addEventListener('click', () => {
    state.pureGeometry = !state.pureGeometry;
    ui.pureToggle.classList.toggle('is-on', state.pureGeometry);
    ui.pureToggle.setAttribute('aria-pressed', String(state.pureGeometry));
    ui.opacitySlider.disabled = state.pureGeometry;
    ui.opacityVal.textContent = state.pureGeometry
      ? '0%'
      : `${Math.round(state.cameraOpacity * 100)}%`;
  });

  ui.subbar.addEventListener('input', (ev) => {
    const input = ev.target as HTMLInputElement;
    if (input.classList.contains('ink-custom__input')) {
      state.playground.sketchColor = input.value.toUpperCase();
      state.playground.eraserActive = false;
      const customWrap = input.closest('.ink-custom');
      const dot = customWrap?.querySelector('.ink-custom__dot') as HTMLElement | null;
      const hex = customWrap?.querySelector('.ink-custom__hex') as HTMLElement | null;
      if (dot) dot.style.background = state.playground.sketchColor;
      if (hex) hex.textContent = state.playground.sketchColor;
      ui.subbar.querySelectorAll('.ink-swatch.is-selected').forEach((el) => el.classList.remove('is-selected'));
      customWrap?.classList.add('is-selected');
      ui.subbar.querySelector('[data-action="toggle-eraser"]')?.classList.remove('is-on');
    }
  });

  ui.subbar.addEventListener('click', (ev) => {
    const target = (ev.target as HTMLElement).closest('button');
    if (!target) return;

    const heavyKey = target.dataset.heavy as keyof HeavyFeatureFlags | undefined;
    if (heavyKey) {
      heavyFeatures[heavyKey] = !heavyFeatures[heavyKey];
      if (heavyKey === 'bodyMask' && heavyFeatures.bodyMask) {
        state.geometryLayers.bodyPatterns = true;
      }
      if (heavyKey === 'entityCensus' && heavyFeatures.entityCensus) {
        state.geometryLayers.objectPatterns = true;
      }
      renderSubbar(ui.subbar);
      return;
    }

    const geoKey = target.dataset.geo as keyof AppState['geometryLayers'] | undefined;
    if (geoKey) {
      state.geometryLayers[geoKey] = !state.geometryLayers[geoKey];
      // On slower machines, turning on Body Patterns or Entity Patterns activates its underlying engine
      if (hardwareProfile.tier === 'lite') {
        if (geoKey === 'bodyPatterns') heavyFeatures.bodyMask = state.geometryLayers.bodyPatterns;
        if (geoKey === 'objectPatterns') heavyFeatures.entityCensus = state.geometryLayers.objectPatterns;
      }
      renderSubbar(ui.subbar);
      return;
    }

    const color = target.dataset.color;
    if (color) {
      state.playground.sketchColor = color;
      state.playground.eraserActive = false;
      renderSubbar(ui.subbar);
      return;
    }

    const sketch = target.dataset.sketch as Exclude<SketchMode, 'off'> | undefined;
    if (sketch) {
      const next: SketchMode = state.playground.sketchMode === sketch ? 'off' : sketch;
      state.playground.sketchMode = next;
      state.playground.sketchPlaying = false;
      state.playground.eraserActive = false;
      state.playground.isDrawingStroke = false;
      if (next === 'off') {
        renderer.playground.clearEpicycles();
      }
      renderSubbar(ui.subbar);
      return;
    }

    const mode = target.dataset.mode as PlaygroundMode | undefined;
    if (mode) {
      state.playground.sketchMode = 'off';
      state.playground.sketchPlaying = false;
      state.playground.eraserActive = false;
      state.playground.mode = mode;
      renderSubbar(ui.subbar);
      return;
    }

    const action = target.dataset.action;
    if (action === 'toggle-grid') {
      state.showGrid = !state.showGrid;
      renderSubbar(ui.subbar);
    } else if (action === 'reset-blinks') {
      metrics.resetBlinks();
    } else if (action === 'toggle-pulses') {
      state.playground.blinkPulsesEnabled = !state.playground.blinkPulsesEnabled;
      renderSubbar(ui.subbar);
    } else if (action === 'toggle-eraser') {
      state.playground.eraserActive = !state.playground.eraserActive;
      if (state.playground.eraserActive) state.playground.sketchPlaying = false;
      renderSubbar(ui.subbar);
    } else if (action === 'toggle-fourier') {
      renderer.playground.toggleFourierPlayback(state.playground);
      renderSubbar(ui.subbar);
    } else if (action === 'clear-epicycles') {
      renderer.playground.clearEpicycles();
      state.playground.sketchPlaying = false;
      state.playground.eraserActive = false;
      renderSubbar(ui.subbar);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    ) {
      return;
    }
    const k = e.key.toLowerCase();
    if (e.key === '1') ui.tabButtons[0]?.click();
    else if (e.key === '2') ui.tabButtons[1]?.click();
    else if (e.key === '3') ui.tabButtons[2]?.click();
    else if (k === 'b') ui.pureToggle.click();
    else if (k === 'r' && running && recorder.isSupported) ui.recordBtn.click();
  });

  // Clean teardown on tab close / reload so webcam LED never stays stuck
  window.addEventListener('pagehide', () => {
    running = false;
    cancelAnimationFrame(rafId);
    if (recorder.isRecording) recorder.stop();
    stopActiveStream();
    tracker.dispose();
  });

  let lastFrameMs = performance.now();
  let smoothFps = 60;
  let lastSketchPlaying = false;
  let lastEraserActive = false;

  let latestFrame: TelemetryFrame = {
    timestamp: lastFrameMs,
    fps: 60,
    videoAspect: 16 / 9,
    face: metrics.updateFace(undefined, undefined, {}, 0, lastFrameMs, 16 / 9),
    hands: [],
    pose: metrics.updatePose(undefined, 16 / 9),
    entities: [],
    counts: { humans: 0, objects: 0, animals: 0 },
    motion: { kineticEnergy: 0, dominantAngleDeg: 0, activeCells: 0, vectors: [] },
    bodyMask: null,
  };

  inspector.update(
    ui.inspectorScroll,
    latestFrame,
    state,
    renderer.playground.liveLissajous,
    renderer.playground.liveRose
  );
  sidebarVisuals.render(
    latestFrame,
    state,
    renderer.playground.liveLissajous,
    renderer.playground.liveRose,
    renderer.playground.getSketchTelemetry()
  );

  const loop = (nowMs: number) => {
    if (!running) return;

    // Pause inference completely when browser tab is hidden to save battery & CPU
    if (document.hidden) {
      lastFrameMs = nowMs;
      rafId = requestAnimationFrame(loop);
      return;
    }

    const dt = Math.max(1, nowMs - lastFrameMs);
    lastFrameMs = nowMs;
    smoothFps = smoothFps * 0.9 + (1000 / dt) * 0.1;

    const videoAspect =
      ui.video.videoWidth && ui.video.videoHeight
        ? ui.video.videoWidth / ui.video.videoHeight
        : 16 / 9;

    const highFreqHandOnly =
      state.activeTab === 'playground' && state.playground.sketchMode !== 'off';
    const detectEntities =
      !highFreqHandOnly &&
      heavyFeatures.entityCensus &&
      (state.activeTab === 'equations' || state.activeTab === 'geometry');
    const computeBodyMask =
      !highFreqHandOnly &&
      heavyFeatures.bodyMask &&
      state.activeTab === 'geometry' &&
      state.geometryLayers.bodyPatterns;
    const runPose = !highFreqHandOnly && heavyFeatures.pose;

    const vision = tracker.detect(
      ui.video,
      nowMs,
      state.mirrorVideo,
      detectEntities,
      computeBodyMask,
      highFreqHandOnly,
      runPose
    );
    const motion =
      highFreqHandOnly || hardwareProfile.tier === 'lite'
        ? { kineticEnergy: 0, dominantAngleDeg: 0, activeCells: 0, vectors: [] }
        : opticalFlow.compute(ui.video, state.mirrorVideo);

    if (vision) {
      const face = metrics.updateFace(
        vision.faceLandmarks,
        vision.faceMatrix,
        vision.blendshapes,
        vision.tongueChromaScore,
        nowMs,
        videoAspect,
        (leftEye, rightEye) => {
          state.playground.blinkPhaseStep += 1;
          renderer.playground.spawnBlinkPulse(leftEye, rightEye, nowMs);
        }
      );
      const hands = metrics.updateHands(
        vision.handsLandmarks,
        vision.handedness,
        nowMs,
        videoAspect
      );
      const pose = metrics.updatePose(vision.poseLandmarks, videoAspect);

      latestFrame = {
        timestamp: nowMs,
        fps: smoothFps,
        videoAspect,
        face,
        hands,
        pose,
        entities: vision.entities,
        counts: vision.counts,
        motion,
        bodyMask: vision.bodyMask,
      };
    } else {
      latestFrame = {
        ...latestFrame,
        timestamp: nowMs,
        fps: smoothFps,
        videoAspect,
        motion,
      };
    }

    renderer.render(ui.canvas, ui.video, latestFrame, state);

    if (recorder.isRecording) {
      recorder.pushFrame(ui.canvas, nowMs);
      const elapsed = recorder.getElapsedFormatted();
      if (elapsed !== lastRecordElapsed) {
        lastRecordElapsed = elapsed;
        ui.recordLabel.textContent = elapsed;
      }
    }

    if (
      state.activeTab === 'playground' &&
      (state.playground.sketchPlaying !== lastSketchPlaying ||
        state.playground.eraserActive !== lastEraserActive)
    ) {
      lastSketchPlaying = state.playground.sketchPlaying;
      lastEraserActive = state.playground.eraserActive;
      renderSubbar(ui.subbar);
    }
    inspector.update(
      ui.inspectorScroll,
      latestFrame,
      state,
      renderer.playground.liveLissajous,
      renderer.playground.liveRose
    );
    sidebarVisuals.render(
      latestFrame,
      state,
      renderer.playground.liveLissajous,
      renderer.playground.liveRose,
      renderer.playground.getSketchTelemetry()
    );

    rafId = requestAnimationFrame(loop);
  };

  ui.initBtn.addEventListener('click', async () => {
    ui.initBtn.disabled = true;
    ui.statusEl.classList.remove('is-error');
    ui.statusEl.textContent = 'Requesting camera permission…';

    try {
      // Run camera acquisition and core Face/Hand model loading concurrently
      const [stream] = await Promise.all([
        openCameraStream(),
        tracker.init((msg) => {
          ui.statusEl.textContent = msg;
        }),
      ]);

      activeStream = stream;
      ui.video.srcObject = stream;
      await ui.video.play();

      const activeDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId;
      void populateCameraList(activeDeviceId);

      // Classify hardware once after MediaPipe delegate calibration
      hardwareProfile = detectHardwareProfile(tracker.isCpuFallback);
      heavyFeatures = getDefaultHeavyFeatures(hardwareProfile);
      if (hardwareProfile.tier === 'lite') {
        state.geometryLayers.bodyPatterns = false;
        state.geometryLayers.objectPatterns = false;
      }
      renderSubbar(ui.subbar);

      ui.gate.classList.add('is-hidden');
      ui.recordBtn.disabled = !recorder.isSupported;
      running = true;
      lastFrameMs = performance.now();
      rafId = requestAnimationFrame(loop);
    } catch (err) {
      stopActiveStream();
      ui.statusEl.classList.add('is-error');
      ui.statusEl.textContent = `Error: ${formatCameraError(err)}`;
      ui.initBtn.disabled = false;
    }
  });
}

bootstrap();

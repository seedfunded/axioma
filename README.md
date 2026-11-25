# Axioma

**Real-time spatial mathematics & living geometry instrument driven by your laptop camera.**

Axioma turns your webcam into an on-device mathematical observatory. Every blink, hand vector, facial proportion, and motion field is computed locally in the browser using WebAssembly/WebGL (MediaPipe Tasks Vision) and rendered at 60 FPS alongside live KaTeX equations.

## Modes (v1)

- **01 · Equations** — Live KaTeX formulas driven by your real-time motion:
  - Eye Aspect Ratio (EAR), blink counter, blinks/min, and inter-blink interval
  - 3D hand velocity, acceleration, Euclidean pinch distance, and finger-joint dot-product angles
  - 3D head Euler angles (pitch, yaw, roll) and Golden Ratio ($\varphi \approx 1.618$) facial proportion
  - Optical-flow kinetic energy and dominant motion angle
- **02 · Geometry** — Live computational & sacred geometry anchored to your body:
  - Delaunay triangulation & dual Voronoi tessellation
  - Dynamic Golden Ratio ($\varphi$) & Fibonacci spiral overlay
  - Optical-flow vector field and decaying hand trajectory splines
- **03 · Playground** — Gesture-controlled mathematical toys:
  - **Lissajous curves** driven by pinch distance, hand height, and blink phase steps
  - **Rhodonea (Rose) polar curves** controlled by hand geometry
  - **Air-Draw Fourier Epicycles** — pinch thumb & index to draw in the air, release to solve a real complex Discrete Fourier Transform (DFT)
  - **Blink-triggered concentric harmonic pulses**

## Controls & Shortcuts

- **Feed Opacity Slider** — Blend raw camera video from `0%` to `100%`
- **Pure Geometry (`B`)** — Instant blackout toggle hiding raw video so only living geometry and equations remain
- **Tabs (`1` / `2` / `3`)** — Switch between Equations, Geometry, and Playground

## Local Development

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`) and click **Initialize Optical Sensor** to grant camera permission. Everything runs 100% locally on your machine—no video ever leaves your browser.

# Axioma

**Real-time spatial mathematics & living geometry observatory driven by your camera.**

**Live Demo:** [seedfunded.github.io/axioma](https://seedfunded.github.io/axioma/) · **License:** [MIT](./LICENSE) · **Contributing:** [CONTRIBUTING.md](./CONTRIBUTING.md)

Axioma turns any laptop or desktop webcam into a 100% on-device mathematical observatory styled after a Swiss white-cube generative art gallery. Every blink, oral movement, hand vector, body silhouette, facial proportion, and mid-air Fourier sketch is computed locally in the browser using WebAssembly & WebGL (MediaPipe Tasks Vision) alongside live KaTeX equations and 60 FPS mathematical figures—no video ever leaves your device.

## Observatory Modes

- **Equations** — Live KaTeX formulas driven by your real-time motion:
  - **Ocular Blink Mechanics**: Eye Aspect Ratio ($\text{EAR}$), blink counter, blinks/min, inter-blink interval, plus a live 6-point ocular aperture polygon & rolling $\text{EAR}(t)$ oscilloscope
  - **Oral & Tongue Kinematics**: Mouth Aspect Ratio ($\text{MAR}$), jaw aperture, and tongue extension tracking with a live parabolic geodesic mesh
  - **Arm & Hand Kinematics**: 3D elbow angles ($\theta_L, \theta_R$), shoulder tilt ($\psi_{\text{sh}}$), hand velocity, acceleration, and finger-joint dot-product angles
  - **3D Head Pose & Golden Proportion**: Real-time $SO(3)$ Euler angles $(\alpha, \beta, \gamma)$ and Golden Ratio ($\varphi \approx 1.618$) facial proportion
  - **Entity Census & Proportions**: Real-time neural counts and aspect-ratio calipers for humans, objects, and animals
- **Geometry** — Living computational & natural geometry anchored to your body and surroundings:
  - **Face Web**, **Body Patterns** (clipped pixel-accurately to your live silhouette), **Entity Patterns**, **Harmonic Constellation (MST)**, **Golden Spiral ($\varphi$)**, and **Hand Trails**
  - **Kinetic Mirror**: Live 1:1 reactive 3D sculptural reconstruction of your face, upper body, arms, and articulated hands on a white-cube gallery pedestal
- **Playground** — Gesture-controlled mathematical laboratory with 4 distinct live sidebar figures:
  - **Lissajous**: Pinch distance sets frequency $a$, hand height sets $b$, and blinks step phase $\delta$, paired with an orthogonal phase-space generator
  - **Rhodonea Rose**: Polar curve $r(\theta) = \cos(\frac{n}{d}\theta)$ driven by hand geometry, paired with a live polar sweep & radial wave plot
  - **Single Stroke & Multi Stroke Fourier Air-Sketch**: Point 1 index finger (or pinch) to write in mid-air in any color from the custom full-spectrum ink plate; open your hand (2+ fingers) to lift the pen. Solves a mirror-closed 96-harmonic complex Discrete Fourier Transform ($\text{DFT}$) with real-time epicycles, partial stroke eraser, and 0.5s spatial astrolabe medallions on camera

## Capture, Controls & Shortcuts

- **Feed Opacity Slider** — Blend raw camera feed from `0%` to `100%`
- **Pure Geometry (`B`)** — Instant blackout toggle hiding raw video so only living geometry and equations remain
- **Rec (`R`)** — Record the live optical stage directly in `720p`, `1080p`, `1440p`, or `4K` (auto-negotiates MP4 / VP9 WebM), then click **Download** to save or **×** to discard
- **Collapsible Sidebar (`›` / `‹`)** — Hide or restore the curatorial inspector panel at any time
- **Multi-Camera Switcher** — Automatically appears in the header when more than one webcam is connected
- **Tabs (`1` / `2` / `3`)** — Switch between Equations, Geometry, and Playground

## Hardware-Adaptive Activation

Axioma keeps every feature available on all supported machines while tailoring default activation to your hardware:

- **Powerful GPU machines**: All features (Face, Hands, Full Pose, Body Silhouette Mask, Entity Census, Kinetic Mirror, and Optical Flow) start enabled at full speed with zero throttling or extra UI clutter.
- **Slower / CPU-fallback machines**: Essential features (Face, Hands, Equations, Face Web, Constellation, Golden Spiral, Trails, and Playground) start enabled for smooth responsiveness, while resource-intensive engines (**Full Pose**, **Body Mask**, **Entity Census**) appear as individually activatable opt-in controls.
- **High-resolution webcam scaling & zero background drain**: Automatically downscales >1280px camera frames for MediaPipe WASM inference, pauses when the browser tab is hidden, and releases camera tracks & WASM memory on page unload.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173` and click **Initialize Optical Sensor** to grant camera permission.

### Production Build

```bash
npm run build
npm run preview
```

## License

MIT — see [LICENSE](./LICENSE).

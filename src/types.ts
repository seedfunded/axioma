export type TabId = 'equations' | 'geometry' | 'playground';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface VideoViewport {
  dx: number;
  dy: number;
  drawW: number;
  drawH: number;
  aspect: number;
}

export interface BlinkPulse {
  x: number;
  y: number;
  bornAt: number;
  maxRadius: number;
}

export interface HandMetrics {
  detected: boolean;
  handedness: string;
  palmCenter: Vec2;
  indexTip: Vec2;
  thumbTip: Vec2;
  pinchDistance: number;       // aspect-corrected normalized distance
  velocity: number;            // normalized units/sec
  acceleration: number;        // normalized units/sec^2
  indexJointAngleDeg: number;  // degrees via dot product
  landmarks: Vec3[];
}

export interface ArmPoseMetrics {
  detected: boolean;
  leftElbowAngleDeg: number | null;
  rightElbowAngleDeg: number | null;
  shoulderTiltDeg: number;
  landmarks: Vec3[];           // 33 MediaPipe Pose landmarks
}

export type ObjectPatternKind =
  | 'golden-grid'
  | 'phyllotaxis'
  | 'honeycomb'
  | 'platonic'
  | 'vesica';

export interface DetectedSceneObject {
  id: string;
  label: string;
  score: number;
  /** Normalized 0..1 box in mirrored video space */
  box: { x: number; y: number; w: number; h: number };
  pattern: ObjectPatternKind;
}

export interface FaceMetrics {
  detected: boolean;
  earLeft: number;
  earRight: number;
  earAvg: number;
  isBlinking: boolean;
  blinkCount: number;
  blinksPerMinute: number;
  lastInterBlinkSec: number | null;
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number;
  goldenRatioScore: number;    // aspect-corrected ratio (target phi = 1.618)
  goldenRatioDelta: number;    // |ratio - phi|
  leftEyeCenter: Vec2;
  rightEyeCenter: Vec2;
  faceBounds: { x: number; y: number; w: number; h: number } | null;
  landmarks: Vec3[];
}

export interface FlowVector {
  x: number;   // normalized 0..1 in video space
  y: number;
  vx: number;
  vy: number;
  mag: number;
}

export interface MotionMetrics {
  kineticEnergy: number;       // normalized 0..100
  dominantAngleDeg: number;
  activeCells: number;
  vectors: FlowVector[];
}

export interface TelemetryFrame {
  timestamp: number;
  fps: number;
  videoAspect: number;
  face: FaceMetrics;
  hands: HandMetrics[];
  pose: ArmPoseMetrics;
  objects: DetectedSceneObject[];
  motion: MotionMetrics;
}

export interface GeometryLayerOptions {
  objectPatterns: boolean;
  constellation: boolean;
  delaunay: boolean;
  goldenSpiral: boolean;
  vectorField: boolean;
  handTrails: boolean;
}

export type PlaygroundMode = 'lissajous' | 'rose' | 'epicycles';

export interface PlaygroundState {
  mode: PlaygroundMode;
  blinkPulsesEnabled: boolean;
  epicycleHarmonics: number;
  isDrawingStroke: boolean;
  strokePoints: Vec2[];
  blinkPhaseStep: number;
}

export interface AppState {
  activeTab: TabId;
  cameraOpacity: number;       // 0..1
  pureGeometry: boolean;
  showGrid: boolean;
  mirrorVideo: boolean;
  geometryLayers: GeometryLayerOptions;
  playground: PlaygroundState;
}

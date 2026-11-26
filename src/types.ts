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
  pinchDistance: number;
  velocity: number;
  acceleration: number;
  indexJointAngleDeg: number;
  landmarks: Vec3[];
}

export interface ArmPoseMetrics {
  detected: boolean;
  leftElbowAngleDeg: number | null;
  rightElbowAngleDeg: number | null;
  shoulderTiltDeg: number;
  landmarks: Vec3[];
}

export type EntityCategory = 'human' | 'object' | 'animal';

export type ObjectPatternKind =
  | 'golden-grid'
  | 'phyllotaxis'
  | 'honeycomb'
  | 'platonic'
  | 'vesica';

export interface DetectedEntity {
  id: string;
  category: EntityCategory;
  index: number;               // 1-based index within category
  displayName: string;         // e.g. "OBJECT 1", "HUMAN 1", "ANIMAL 1"
  score: number;
  box: { x: number; y: number; w: number; h: number };
  pattern: ObjectPatternKind;
}

export interface EntityCounts {
  humans: number;
  objects: number;
  animals: number;
}

export interface MouthMetrics {
  mar: number;                 // aspect-corrected Mouth Aspect Ratio
  jawOpen: number;             // 0..1 blendshape
  tongueOut: number;           // 0..1 blendshape
  isMouthOpen: boolean;
  isTongueOut: boolean;
  tongueCount: number;
  mouthCenter: Vec2;
  upperLip: Vec2;
  lowerLip: Vec2;
  leftCorner: Vec2;
  rightCorner: Vec2;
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
  goldenRatioScore: number;
  goldenRatioDelta: number;
  leftEyeCenter: Vec2;
  rightEyeCenter: Vec2;
  faceBounds: { x: number; y: number; w: number; h: number } | null;
  mouth: MouthMetrics;
  landmarks: Vec3[];
}

export interface FlowVector {
  x: number;
  y: number;
  vx: number;
  vy: number;
  mag: number;
}

export interface MotionMetrics {
  kineticEnergy: number;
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
  entities: DetectedEntity[];
  counts: EntityCounts;
  motion: MotionMetrics;
  bodyMask: HTMLCanvasElement | null;
}

export interface GeometryLayerOptions {
  faceWeb: boolean;
  bodyPatterns: boolean;
  objectPatterns: boolean;
  constellation: boolean;
  goldenSpiral: boolean;
  vectorField: boolean;
  handTrails: boolean;
}

export type PlaygroundMode = 'lissajous' | 'rose';
export type SketchMode = 'off' | 'single' | 'multi';

export interface PlaygroundState {
  mode: PlaygroundMode;
  sketchMode: SketchMode;
  sketchPlaying: boolean;
  sketchStrokeCount: number;
  sketchColor: string;
  eraserActive: boolean;
  blinkPulsesEnabled: boolean;
  epicycleHarmonics: number;
  isDrawingStroke: boolean;
  strokePoints: Vec2[];
  blinkPhaseStep: number;
}

export interface AppState {
  activeTab: TabId;
  cameraOpacity: number;
  pureGeometry: boolean;
  showGrid: boolean;
  mirrorVideo: boolean;
  geometryLayers: GeometryLayerOptions;
  playground: PlaygroundState;
}

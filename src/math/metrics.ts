import type { FaceMetrics, HandMetrics, Vec2, Vec3 } from '../types';

export const PHI = (1 + Math.sqrt(5)) / 2; // 1.6180339887...

// MediaPipe FaceMesh eye landmark indices for Eye Aspect Ratio (EAR)
const LEFT_EYE = [33, 160, 158, 133, 153, 144] as const;
const RIGHT_EYE = [362, 385, 387, 263, 373, 380] as const;

function dist2D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function computeEAR(lm: Vec3[], idx: readonly [number, number, number, number, number, number]): number {
  const p1 = lm[idx[0]];
  const p2 = lm[idx[1]];
  const p3 = lm[idx[2]];
  const p4 = lm[idx[3]];
  const p5 = lm[idx[4]];
  const p6 = lm[idx[5]];
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0.3;
  const vertical = dist2D(p2, p6) + dist2D(p3, p5);
  const horizontal = Math.max(1e-5, 2 * dist2D(p1, p4));
  return vertical / horizontal;
}

function computeJointAngleDeg(a: Vec3, b: Vec3, c: Vec3): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const uz = a.z - b.z;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = c.z - b.z;
  const dot = ux * vx + uy * vy + uz * vz;
  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-6 || magV < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, dot / (magU * magV)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Extracts Euler angles (pitch, yaw, roll in degrees) from a 4x4 column-major or row-major
 * MediaPipe facial transformation matrix.
 */
function matrixToEulerDeg(m: Float32Array | number[] | undefined): {
  pitch: number;
  yaw: number;
  roll: number;
} {
  if (!m || m.length < 16) {
    return { pitch: 0, yaw: 0, roll: 0 };
  }
  // Row-major rotation submatrix from MediaPipe Matrix4x4
  const r00 = m[0];
  const r10 = m[4];
  const r20 = m[8];
  const r21 = m[9];
  const r22 = m[10];

  const sy = Math.hypot(r00, r10);
  const singular = sy < 1e-6;
  let pitch: number;
  let yaw: number;
  let roll: number;

  if (!singular) {
    pitch = Math.atan2(r21, r22);
    yaw = Math.atan2(-r20, sy);
    roll = Math.atan2(r10, r00);
  } else {
    pitch = Math.atan2(-m[6], m[5]);
    yaw = Math.atan2(-r20, sy);
    roll = 0;
  }

  const toDeg = 180 / Math.PI;
  return {
    pitch: pitch * toDeg,
    yaw: yaw * toDeg,
    roll: roll * toDeg,
  };
}

interface PrevHandState {
  pos: Vec3;
  vel: number;
  time: number;
}

export class MetricsEngine {
  private blinkCount = 0;
  private wasBlinking = false;
  private blinkTimestamps: number[] = [];
  private lastBlinkTime: number | null = null;
  private lastInterBlinkSec: number | null = null;
  private smoothedEar = 0.3;

  private prevHands = new Map<string, PrevHandState>();

  public resetBlinks(): void {
    this.blinkCount = 0;
    this.blinkTimestamps = [];
    this.lastBlinkTime = null;
    this.lastInterBlinkSec = null;
  }

  public updateFace(
    landmarks: Vec3[] | undefined,
    matrixData: Float32Array | number[] | undefined,
    nowMs: number,
    onBlink?: (leftEye: Vec2, rightEye: Vec2) => void
  ): FaceMetrics {
    if (!landmarks || landmarks.length < 400) {
      return {
        detected: false,
        earLeft: 0,
        earRight: 0,
        earAvg: 0,
        isBlinking: false,
        blinkCount: this.blinkCount,
        blinksPerMinute: this.computeBlinksPerMinute(nowMs),
        lastInterBlinkSec: this.lastInterBlinkSec,
        pitchDeg: 0,
        yawDeg: 0,
        rollDeg: 0,
        goldenRatioScore: 0,
        goldenRatioDelta: 0,
        leftEyeCenter: { x: 0.45, y: 0.45 },
        rightEyeCenter: { x: 0.55, y: 0.45 },
        faceBounds: null,
        landmarks: [],
      };
    }

    const earLeft = computeEAR(landmarks, LEFT_EYE);
    const earRight = computeEAR(landmarks, RIGHT_EYE);
    const rawEar = (earLeft + earRight) * 0.5;
    this.smoothedEar = this.smoothedEar * 0.45 + rawEar * 0.55;

    // Hysteresis threshold for clean, flicker-free blink counting
    const closeThresh = 0.21;
    const openThresh = 0.25;
    const isBlinking = this.wasBlinking
      ? this.smoothedEar < openThresh
      : this.smoothedEar < closeThresh;

    const leftEyeCenter: Vec2 = {
      x: (landmarks[33].x + landmarks[133].x) * 0.5,
      y: (landmarks[159].y + landmarks[145].y) * 0.5,
    };
    const rightEyeCenter: Vec2 = {
      x: (landmarks[362].x + landmarks[263].x) * 0.5,
      y: (landmarks[386].y + landmarks[374].y) * 0.5,
    };

    if (isBlinking && !this.wasBlinking) {
      this.blinkCount += 1;
      if (this.lastBlinkTime !== null) {
        this.lastInterBlinkSec = (nowMs - this.lastBlinkTime) / 1000;
      }
      this.lastBlinkTime = nowMs;
      this.blinkTimestamps.push(nowMs);
      onBlink?.(leftEyeCenter, rightEyeCenter);
    }
    this.wasBlinking = isBlinking;

    // Compute face bounding box & classical facial height / bizygomatic width ratio
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const p of landmarks) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const forehead = landmarks[10];
    const chin = landmarks[152];
    const leftCheek = landmarks[234];
    const rightCheek = landmarks[454];
    const faceHeight = dist2D(forehead, chin);
    const faceWidth = Math.max(1e-4, dist2D(leftCheek, rightCheek));
    // Classical facial proportion scaled with aspect ratio assumption (16:9 -> 1.777)
    const ratio = (faceHeight / faceWidth) * 1.15;

    const euler = matrixToEulerDeg(matrixData);

    return {
      detected: true,
      earLeft,
      earRight,
      earAvg: this.smoothedEar,
      isBlinking,
      blinkCount: this.blinkCount,
      blinksPerMinute: this.computeBlinksPerMinute(nowMs),
      lastInterBlinkSec: this.lastInterBlinkSec,
      pitchDeg: euler.pitch,
      yawDeg: euler.yaw,
      rollDeg: euler.roll,
      goldenRatioScore: ratio,
      goldenRatioDelta: Math.abs(ratio - PHI),
      leftEyeCenter,
      rightEyeCenter,
      faceBounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
      landmarks,
    };
  }

  public updateHands(
    handsLandmarks: Vec3[][],
    handednessList: string[],
    nowMs: number
  ): HandMetrics[] {
    const results: HandMetrics[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < handsLandmarks.length; i++) {
      const lm = handsLandmarks[i];
      if (!lm || lm.length < 21) continue;

      const label = handednessList[i] || `Hand ${i + 1}`;
      const key = `${label}-${i}`;
      seenKeys.add(key);

      // Palm center from wrist (0), index MCP (5), pinky MCP (17)
      const palm3D: Vec3 = {
        x: (lm[0].x + lm[5].x + lm[17].x) / 3,
        y: (lm[0].y + lm[5].y + lm[17].y) / 3,
        z: (lm[0].z + lm[5].z + lm[17].z) / 3,
      };

      let velocity = 0;
      let acceleration = 0;
      const prev = this.prevHands.get(key);
      if (prev) {
        const dt = Math.max(0.008, (nowMs - prev.time) / 1000);
        const rawVel = dist3D(palm3D, prev.pos) / dt;
        velocity = prev.vel * 0.45 + rawVel * 0.55;
        acceleration = (velocity - prev.vel) / dt;
      }
      this.prevHands.set(key, { pos: palm3D, vel: velocity, time: nowMs });

      const thumbTip = lm[4];
      const indexTip = lm[8];
      const pinchDistance = dist3D(thumbTip, indexTip);
      const indexJointAngleDeg = computeJointAngleDeg(lm[5], lm[6], lm[7]);

      results.push({
        detected: true,
        handedness: label,
        palmCenter: { x: palm3D.x, y: palm3D.y },
        indexTip: { x: indexTip.x, y: indexTip.y },
        thumbTip: { x: thumbTip.x, y: thumbTip.y },
        pinchDistance,
        velocity,
        acceleration,
        indexJointAngleDeg,
        landmarks: lm,
      });
    }

    for (const k of this.prevHands.keys()) {
      if (!seenKeys.has(k)) this.prevHands.delete(k);
    }

    return results;
  }

  private computeBlinksPerMinute(nowMs: number): number {
    const windowMs = 60_000;
    this.blinkTimestamps = this.blinkTimestamps.filter((t) => nowMs - t <= windowMs);
    return this.blinkTimestamps.length;
  }
}

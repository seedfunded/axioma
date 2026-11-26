import type {
  ArmPoseMetrics,
  FaceMetrics,
  HandMetrics,
  MouthMetrics,
  Vec2,
  Vec3,
} from '../types';

export const PHI = (1 + Math.sqrt(5)) / 2;

const LEFT_EYE = [33, 160, 158, 133, 153, 144] as const;
const RIGHT_EYE = [362, 385, 387, 263, 373, 380] as const;

function dist2DAspect(a: Vec3, b: Vec3, aspect: number): number {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function dist3DAspect(a: Vec3, b: Vec3, aspect: number): number {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  const dz = (a.z - b.z) * aspect;
  return Math.hypot(dx, dy, dz);
}

function computeEAR(
  lm: Vec3[],
  idx: readonly [number, number, number, number, number, number],
  aspect: number
): number {
  const p1 = lm[idx[0]];
  const p2 = lm[idx[1]];
  const p3 = lm[idx[2]];
  const p4 = lm[idx[3]];
  const p5 = lm[idx[4]];
  const p6 = lm[idx[5]];
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0.28;
  const vertical = dist2DAspect(p2, p6, aspect) + dist2DAspect(p3, p5, aspect);
  const horizontal = Math.max(1e-5, 2 * dist2DAspect(p1, p4, aspect));
  return vertical / horizontal;
}

function computeJointAngleDeg(a: Vec3, b: Vec3, c: Vec3, aspect: number): number {
  const ux = (a.x - b.x) * aspect;
  const uy = a.y - b.y;
  const uz = (a.z - b.z) * aspect;
  const vx = (c.x - b.x) * aspect;
  const vy = c.y - b.y;
  const vz = (c.z - b.z) * aspect;
  const dot = ux * vx + uy * vy + uz * vz;
  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-6 || magV < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, dot / (magU * magV)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function matrixToEulerDeg(m: Float32Array | number[] | undefined): {
  pitch: number;
  yaw: number;
  roll: number;
} {
  if (!m || m.length < 16) return { pitch: 0, yaw: 0, roll: 0 };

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
  return { pitch: pitch * toDeg, yaw: yaw * toDeg, roll: roll * toDeg };
}

interface PrevHandState {
  pos: Vec3;
  vel: number;
  time: number;
}

const EMPTY_MOUTH: MouthMetrics = {
  mar: 0,
  jawOpen: 0,
  tongueOut: 0,
  isMouthOpen: false,
  isTongueOut: false,
  tongueCount: 0,
  mouthCenter: { x: 0.5, y: 0.6 },
  upperLip: { x: 0.5, y: 0.59 },
  lowerLip: { x: 0.5, y: 0.61 },
  leftCorner: { x: 0.47, y: 0.6 },
  rightCorner: { x: 0.53, y: 0.6 },
};

export class MetricsEngine {
  private blinkCount = 0;
  private wasBlinking = false;
  private blinkTimestamps: number[] = [];
  private lastBlinkTime: number | null = null;
  private lastInterBlinkSec: number | null = null;
  private smoothedEar = 0.28;

  private tongueCount = 0;
  private wasTongueOut = false;

  private prevHands = new Map<string, PrevHandState>();

  public resetBlinks(): void {
    this.blinkCount = 0;
    this.blinkTimestamps = [];
    this.lastBlinkTime = null;
    this.lastInterBlinkSec = null;
    this.tongueCount = 0;
  }

  public updateFace(
    landmarks: Vec3[] | undefined,
    matrixData: Float32Array | number[] | undefined,
    blendshapes: Record<string, number>,
    tongueChromaScore: number,
    nowMs: number,
    aspect: number,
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
        mouth: { ...EMPTY_MOUTH, tongueCount: this.tongueCount },
        landmarks: [],
      };
    }

    const earLeft = computeEAR(landmarks, LEFT_EYE, aspect);
    const earRight = computeEAR(landmarks, RIGHT_EYE, aspect);
    const rawEar = (earLeft + earRight) * 0.5;
    this.smoothedEar = this.smoothedEar * 0.4 + rawEar * 0.6;

    const closeThresh = 0.19;
    const openThresh = 0.22;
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

    // Mouth & Tongue Kinematics (aspect-corrected MAR + ARKit blendshapes)
    const upperLip = landmarks[13];
    const lowerLip = landmarks[14];
    const leftCorner = landmarks[78];
    const rightCorner = landmarks[308];
    const mouthHeight = dist2DAspect(upperLip, lowerLip, aspect);
    const mouthWidth = Math.max(1e-5, dist2DAspect(leftCorner, rightCorner, aspect));
    const mar = mouthHeight / mouthWidth;

    const jawOpen = blendshapes['jawOpen'] ?? Math.min(1, mar * 1.4);
    const blendTongue = blendshapes['tongueOut'] ?? 0;
    // Combine neural blendshape + oral chroma score + wide jaw aperture for rock-solid tongue detection
    const combinedTongue = Math.min(
      1,
      Math.max(blendTongue, jawOpen > 0.28 ? tongueChromaScore * 0.92 : 0)
    );
    const isTongueOut =
      combinedTongue > 0.34 || (jawOpen > 0.42 && mar > 0.42 && tongueChromaScore > 0.25);
    const isMouthOpen = mar > 0.18 || jawOpen > 0.22 || isTongueOut;

    if (isTongueOut && !this.wasTongueOut) {
      this.tongueCount += 1;
    }
    this.wasTongueOut = isTongueOut;

    const mouth: MouthMetrics = {
      mar,
      jawOpen,
      tongueOut: combinedTongue,
      isMouthOpen,
      isTongueOut,
      tongueCount: this.tongueCount,
      mouthCenter: {
        x: (upperLip.x + lowerLip.x) * 0.5,
        y: (upperLip.y + lowerLip.y) * 0.5,
      },
      upperLip: { x: upperLip.x, y: upperLip.y },
      lowerLip: { x: lowerLip.x, y: lowerLip.y },
      leftCorner: { x: leftCorner.x, y: leftCorner.y },
      rightCorner: { x: rightCorner.x, y: rightCorner.y },
    };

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
    const faceHeight = dist2DAspect(forehead, chin, aspect);
    const faceWidth = Math.max(1e-4, dist2DAspect(leftCheek, rightCheek, aspect));
    const ratio = (faceHeight / faceWidth) * 1.18;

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
      mouth,
      landmarks,
    };
  }

  public updateHands(
    handsLandmarks: Vec3[][],
    handednessList: string[],
    nowMs: number,
    aspect: number
  ): HandMetrics[] {
    const results: HandMetrics[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < handsLandmarks.length; i++) {
      const lm = handsLandmarks[i];
      if (!lm || lm.length < 21) continue;

      const label = handednessList[i] || `Hand ${i + 1}`;
      const key = `${label}-${i}`;
      seenKeys.add(key);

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
        const rawVel = dist3DAspect(palm3D, prev.pos, aspect) / dt;
        velocity = prev.vel * 0.45 + rawVel * 0.55;
        acceleration = (velocity - prev.vel) / dt;
      }
      this.prevHands.set(key, { pos: palm3D, vel: velocity, time: nowMs });

      const thumbTip = lm[4];
      const indexTip = lm[8];
      const pinchDistance = dist3DAspect(thumbTip, indexTip, aspect);
      const indexJointAngleDeg = computeJointAngleDeg(lm[5], lm[6], lm[7], aspect);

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

  public updatePose(landmarks: Vec3[] | undefined, aspect: number): ArmPoseMetrics {
    if (!landmarks || landmarks.length < 17) {
      return {
        detected: false,
        leftElbowAngleDeg: null,
        rightElbowAngleDeg: null,
        shoulderTiltDeg: 0,
        landmarks: [],
      };
    }

    const lShoulder = landmarks[11];
    const rShoulder = landmarks[12];
    const lElbow = landmarks[13];
    const rElbow = landmarks[14];
    const lWrist = landmarks[15];
    const rWrist = landmarks[16];

    const inFrame = (p: Vec3 | undefined): boolean =>
      !!p && p.x >= -0.05 && p.x <= 1.05 && p.y >= -0.05 && p.y <= 1.05;

    const leftElbowAngleDeg =
      inFrame(lShoulder) && inFrame(lElbow) && inFrame(lWrist)
        ? computeJointAngleDeg(lShoulder, lElbow, lWrist, aspect)
        : null;

    const rightElbowAngleDeg =
      inFrame(rShoulder) && inFrame(rElbow) && inFrame(rWrist)
        ? computeJointAngleDeg(rShoulder, rElbow, rWrist, aspect)
        : null;

    const dx = (rShoulder.x - lShoulder.x) * aspect;
    const dy = rShoulder.y - lShoulder.y;
    const shoulderTiltDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    return {
      detected: true,
      leftElbowAngleDeg,
      rightElbowAngleDeg,
      shoulderTiltDeg,
      landmarks,
    };
  }

  private computeBlinksPerMinute(nowMs: number): number {
    const windowMs = 60_000;
    this.blinkTimestamps = this.blinkTimestamps.filter((t) => nowMs - t <= windowMs);
    return this.blinkTimestamps.length;
  }
}

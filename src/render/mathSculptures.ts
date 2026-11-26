import { PHI } from '../math/metrics';

const IVORY = '#EFECE4';
const CELADON = '#5C9B8A';
const OCHRE = '#C8A25A';
const HALO = 'rgba(12, 13, 14, 0.56)';

function rotate3D(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
  az: number
): [number, number, number] {
  const cY = Math.cos(ay); const sY = Math.sin(ay);
  const x1 = x * cY - z * sY;
  const z1 = x * sY + z * cY;

  const cX = Math.cos(ax); const sX = Math.sin(ax);
  const y2 = y * cX - z1 * sX;
  const z2 = y * sX + z1 * cX;

  const cZ = Math.cos(az); const sZ = Math.sin(az);
  return [x1 * cZ - y2 * sZ, x1 * sZ + y2 * cZ, z2];
}

// Exact Small Stellated Dodecahedron {5/2, 5} topology
const SSD_RAW_VERTS: [number, number, number][] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
];
const SSD_NORM = Math.hypot(1, PHI);
const SSD_VERTS: [number, number, number][] = SSD_RAW_VERTS.map(([x, y, z]) => [
  x / SSD_NORM,
  y / SSD_NORM,
  z / SSD_NORM,
]);

const SSD_EDGES: [number, number][] = [];
for (let i = 0; i < SSD_VERTS.length; i++) {
  for (let j = i + 1; j < SSD_VERTS.length; j++) {
    const d = Math.hypot(
      SSD_VERTS[i][0] - SSD_VERTS[j][0],
      SSD_VERTS[i][1] - SSD_VERTS[j][1],
      SSD_VERTS[i][2] - SSD_VERTS[j][2]
    );
    if (d > 1.58 && d < 1.82) {
      SSD_EDGES.push([i, j]);
    }
  }
}

export function drawStellatedDodecahedron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  tSec: number,
  yawOffset = 0,
  rollOffset = 0
): void {
  const ay = tSec * 0.34 + yawOffset;
  const ax = 0.32 + Math.sin(tSec * 0.24) * 0.12;
  const az = rollOffset;
  const cam = 3.5;

  const proj = SSD_VERTS.map(([vx, vy, vz]) => {
    const [rx, ry, rz] = rotate3D(vx, vy, vz, ax, ay, az);
    const p = cam / (cam - rz);
    return { x: cx + rx * radius * p, y: cy + ry * radius * p, z: rz, p };
  });

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(200, 162, 90, 0.32)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (const [a, b] of SSD_EDGES) {
    if ((proj[a].z + proj[b].z) * 0.5 < 0) {
      ctx.moveTo(proj[a].x, proj[a].y);
      ctx.lineTo(proj[b].x, proj[b].y);
    }
  }
  ctx.stroke();

  ctx.beginPath();
  for (const [a, b] of SSD_EDGES) {
    if ((proj[a].z + proj[b].z) * 0.5 >= 0) {
      ctx.moveTo(proj[a].x, proj[a].y);
      ctx.lineTo(proj[b].x, proj[b].y);
    }
  }
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(239, 236, 228, 0.88)';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  for (const pt of proj) {
    const front = pt.z >= 0;
    ctx.fillStyle = front ? OCHRE : 'rgba(200, 162, 90, 0.44)';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, front ? 2.4 * pt.p : 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawAlignedMobiusStrip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  majorR: number,
  halfWidth: number,
  axisAngle: number,
  tSec: number,
  squashY = 0.42
): void {
  const uSteps = 64;
  const vLines = [-1, -0.5, 0, 0.5, 1];
  const phase = tSec * 0.45;
  const cam = 4.6;

  const cosA = Math.cos(axisAngle);
  const sinA = Math.sin(axisAngle);

  const projectMobius = (u: number, vNorm: number) => {
    const uShift = u + phase;
    const v = vNorm * halfWidth;
    const halfU = uShift * 0.5;
    const r = majorR + v * Math.cos(halfU);
    const lx = r * Math.cos(uShift);
    const ly = r * Math.sin(uShift) * squashY + v * Math.sin(halfU) * 0.88;
    const lz = (r * Math.sin(uShift)) / Math.max(1, majorR);

    const p = cam / (cam - lz * 0.75);
    const sx = lx * p;
    const sy = ly * p;
    return {
      x: cx + sx * cosA - sy * sinA,
      y: cy + sx * sinA + sy * cosA,
      z: lz,
    };
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(92, 155, 138, 0.40)';
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  for (let i = 0; i < uSteps; i += 2) {
    const u = (i / uSteps) * Math.PI * 2;
    const a = projectMobius(u, -1);
    const b = projectMobius(u, 1);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();

  for (const vNorm of vLines) {
    const isBoundary = Math.abs(vNorm) === 1;
    const isCenter = vNorm === 0;

    ctx.beginPath();
    for (let i = 0; i <= uSteps; i++) {
      const u = (i / uSteps) * Math.PI * 2;
      const pt = projectMobius(u, vNorm);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }

    if (isBoundary) {
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.86)';
      ctx.lineWidth = 1.05;
      ctx.stroke();
    } else if (isCenter) {
      ctx.strokeStyle = 'rgba(239, 236, 228, 0.65)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(92, 155, 138, 0.40)';
      ctx.lineWidth = 0.65;
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawContinuousSquareSpiral(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerSize: number,
  baseAngle: number,
  tSec: number,
  direction = 1
): void {
  const layers = 14;
  const stepAngle = 0.148 * direction;
  const shrink = 1 / (Math.cos(Math.abs(stepAngle)) + Math.sin(Math.abs(stepAngle)));
  const rot = baseAngle + Math.sin(tSec * 0.45) * 0.14 * direction;

  ctx.save();
  ctx.translate(cx, cy);

  let size = outerSize;
  let angle = rot;

  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const half = size * 0.5;

    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.rect(-half, -half, size, size);

    if (i === 0) {
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.84)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else {
      const alpha = (0.74 - t * 0.44).toFixed(2);
      ctx.strokeStyle =
        i % 3 === 0
          ? `rgba(200, 162, 90, ${alpha})`
          : `rgba(239, 236, 228, ${alpha})`;
      ctx.lineWidth = 0.85 - t * 0.25;
      ctx.stroke();
    }

    ctx.restore();
    size *= shrink;
    angle += stepAngle;
  }

  ctx.fillStyle = IVORY;
  ctx.beginPath();
  ctx.arc(0, 0, 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawTrefoilKnot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  tSec: number,
  alignAngle = 0,
  phase = 0
): void {
  const steps = 96;
  const ax = 0.52 + Math.sin(tSec * 0.35 + phase) * 0.16;
  const ay = tSec * 0.38 + phase;
  const cam = 4.2;

  const evalKnot = (t: number, radialScale: number) => {
    const x = (Math.sin(t) + 2 * Math.sin(2 * t)) * 0.33 * radialScale;
    const y = (Math.cos(t) - 2 * Math.cos(2 * t)) * 0.33 * radialScale;
    const z = -Math.sin(3 * t) * 0.34 * radialScale;
    const [rx, ry, rz] = rotate3D(x, y, z, ax, ay, alignAngle);
    const p = cam / (cam - rz);
    return { x: cx + rx * radius * p, y: cy + ry * radius * p };
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(200, 162, 90, 0.34)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  for (let i = 0; i < steps; i += 3) {
    const t = (i / steps) * Math.PI * 2;
    const p1 = evalKnot(t, 0.88);
    const p2 = evalKnot(t, 1.12);
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
  }
  ctx.stroke();

  for (const [scale, color, width] of [
    [1.12, CELADON, 1.0],
    [0.88, 'rgba(239, 236, 228, 0.74)', 0.85],
  ] as const) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const pt = evalKnot(t, scale);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.strokeStyle = HALO;
    ctx.lineWidth = width + 1.1;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 5. Silhouette-Adaptive Full-Torso Stacked Infinity Triangle Tessellation
 *    Uses rock-solid visible shoulder projection (never drifts from off-screen hip
 *    hallucinations!) with generous full-body width, then is pixel-masked by
 *    BodyMaskEngine so every single stacked Infinity Triangle clings edge-to-edge
 *    across the user's real chest & torso in any posture.
 */
export function drawStackedInfinityTriangles(
  ctx: CanvasRenderingContext2D,
  sL: { x: number; y: number },
  sR: { x: number; y: number },
  visibleHL: { x: number; y: number } | null,
  visibleHR: { x: number; y: number } | null,
  shoulderW: number,
  shAngle: number,
  shoulderZDiff: number,
  motionEnergy: number,
  tSec: number,
  hasBodyMask: boolean
): void {
  const lerp2 = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });

  const downX = -Math.sin(shAngle);
  const downY = Math.cos(shAngle);

  // Only trust hips if BOTH hips are genuinely visible inside frame;
  // otherwise project cleanly down along the torso spine so raising an arm never warps the grid!
  const torsoDepth = shoulderW * 1.65;
  const hL = visibleHL && visibleHR ? visibleHL : { x: sL.x + downX * torsoDepth, y: sL.y + downY * torsoDepth };
  const hR = visibleHL && visibleHR ? visibleHR : { x: sR.x + downX * torsoDepth, y: sR.y + downY * torsoDepth };

  // Generous full-width quad (when bodyMask is active, overscan slightly so the live
  // pixel silhouette clips it cleanly right to the real edges of the user's shirt!)
  const padSide = hasBodyMask ? -0.10 : 0.04;
  const topLeft = lerp2(lerp2(sL, sR, padSide), hL, 0.05);
  const topRight = lerp2(lerp2(sR, sL, padSide), hR, 0.05);
  const botLeft = lerp2(hL, hR, padSide);
  const botRight = lerp2(hR, hL, padSide);

  const yawWarp = Math.max(-0.28, Math.min(0.28, shoulderZDiff * 1.1));

  const mapUV = (uRaw: number, v: number) => {
    const u = uRaw + yawWarp * uRaw * (1 - uRaw);
    const top = lerp2(topLeft, topRight, u);
    const bot = lerp2(botLeft, botRight, u);
    return lerp2(top, bot, v);
  };

  ctx.save();
  ctx.beginPath();
  const bSteps = 10;
  for (let i = 0; i <= bSteps; i++) {
    const p = mapUV(i / bSteps, 0);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let i = 1; i <= bSteps; i++) ctx.lineTo(mapUV(1, i / bSteps).x, mapUV(1, i / bSteps).y);
  for (let i = bSteps - 1; i >= 0; i--) ctx.lineTo(mapUV(i / bSteps, 1).x, mapUV(i / bSteps, 1).y);
  for (let i = bSteps - 1; i >= 0; i--) ctx.lineTo(mapUV(0, i / bSteps).x, mapUV(0, i / bSteps).y);
  ctx.closePath();
  ctx.clip();

  const torsoH = Math.max(
    shoulderW * 1.1,
    Math.hypot(
      (botLeft.x + botRight.x) * 0.5 - (topLeft.x + topRight.x) * 0.5,
      (botLeft.y + botRight.y) * 0.5 - (topLeft.y + topRight.y) * 0.5
    )
  );
  const cols = 5;
  const du = 1 / cols;
  const rows = Math.max(5, Math.round((torsoH / Math.max(40, shoulderW)) * cols * 1.05));
  const dv = 1 / rows;

  const layers = 7;
  const baseTwist = 0.135 + Math.min(0.05, motionEnergy * 0.0012);
  const shrink = Math.sin(Math.PI / 3) / Math.sin(Math.PI / 3 + baseTwist);

  ctx.lineJoin = 'miter';

  const drawDeformedInfinityTri = (
    A: { x: number; y: number },
    B: { x: number; y: number },
    C: { x: number; y: number },
    dir: number,
    phaseOffset: number
  ) => {
    const frac = Math.max(
      0.09,
      Math.min(0.23, 0.145 + Math.sin(tSec * 0.9 + phaseOffset) * 0.015 + (1 - shrink) * 0.1)
    );
    let p0 = A;
    let p1 = B;
    let p2 = C;

    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.closePath();

      if (l === 0) {
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(239, 236, 228, 0.74)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else if (l % 2 === 0) {
        const alpha = (0.68 - t * 0.36).toFixed(2);
        ctx.strokeStyle = `rgba(200, 162, 90, ${alpha})`;
        ctx.lineWidth = 0.72 - t * 0.18;
        ctx.stroke();
      } else {
        const alpha = (0.58 - t * 0.34).toFixed(2);
        ctx.strokeStyle = `rgba(239, 236, 228, ${alpha})`;
        ctx.lineWidth = 0.64 - t * 0.18;
        ctx.stroke();
      }

      const f = dir > 0 ? frac : 1 - frac;
      const n0 = lerp2(p0, p1, f);
      const n1 = lerp2(p1, p2, f);
      const n2 = lerp2(p2, p0, f);
      p0 = n0;
      p1 = n1;
      p2 = n2;
    }
  };

  for (let row = 0; row < rows; row++) {
    const v0 = row * dv;
    const v1 = (row + 1) * dv;
    const stagger = (row % 2) * (du * 0.5);

    for (let col = -1; col <= cols + 1; col++) {
      const uLeft = col * du - stagger;
      const uMid = uLeft + du * 0.5;
      const uRight = uLeft + du;

      drawDeformedInfinityTri(
        mapUV(uMid, v0),
        mapUV(uRight, v1),
        mapUV(uLeft, v1),
        1,
        row * 0.4 + col * 0.3
      );
      drawDeformedInfinityTri(
        mapUV(uMid, v0),
        mapUV(uMid + du, v0),
        mapUV(uRight, v1),
        -1,
        row * 0.4 + col * 0.3 + 1.2
      );
    }
  }

  ctx.restore();
}

/**
 * 6. Neckerchief-Shaped Natural Orb-Weaver Spider Web
 *    Wraps snugly around the neck column like a silk neckerchief (strictly separated
 *    below the chin/face with zero face connection, draping into a soft V-collar over
 *    the sternal notch), bends along the curved Bezier neck spine with 3D yaw shift,
 *    and is pixel-clipped to the live BodyMaskEngine neck silhouette.
 */
export function drawNeckSpiderWebNeckerchief(
  ctx: CanvasRenderingContext2D,
  neckTop: { x: number; y: number },
  neckBot: { x: number; y: number },
  shoulderW: number,
  shAngle: number,
  headRollRad: number,
  headYawRad: number
): void {
  const dx = neckBot.x - neckTop.x;
  const dy = neckBot.y - neckTop.y;
  const neckLen = Math.hypot(dx, dy);
  if (neckLen < 14) return;

  const ctrlX = (neckTop.x + neckBot.x) * 0.5 - Math.sin(headRollRad) * neckLen * 0.14;
  const ctrlY = (neckTop.y + neckBot.y) * 0.5;

  const evalSpine = (t: number) => {
    const omt = 1 - t;
    return {
      x: omt * omt * neckTop.x + 2 * omt * t * ctrlX + t * t * neckBot.x,
      y: omt * omt * neckTop.y + 2 * omt * t * ctrlY + t * t * neckBot.y,
    };
  };

  const evalRight = (t: number) => {
    const eps = 0.02;
    const a = evalSpine(Math.max(0, t - eps));
    const b = evalSpine(Math.min(1, t + eps));
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const l = Math.max(1e-4, Math.hypot(vx, vy));
    const nx = vy / l;
    const ny = -vx / l;
    const sRx = Math.cos(shAngle);
    const sRy = Math.sin(shAngle);
    const blend = t * 0.45;
    const rx = nx * (1 - blend) + sRx * blend;
    const ry = ny * (1 - blend) + sRy * blend;
    const rl = Math.max(1e-4, Math.hypot(rx, ry));
    return { x: rx / rl, y: ry / rl };
  };

  const yawShift = Math.max(-0.36, Math.min(0.36, Math.sin(headYawRad) * 0.48));
  const baseHalfW = shoulderW * 0.22;

  const neckPt = (u: number, v: number) => {
    const c = evalSpine(v);
    const r = evalRight(v);
    const flare = 0.72 + Math.pow(v, 1.25) * 0.78;
    const uCyl = Math.sin(u * Math.PI * 0.48) + yawShift * (1 - u * u) * (1 - v * 0.45);
    return {
      x: c.x + r.x * (uCyl * baseHalfW * flare),
      y: c.y + r.y * (uCyl * baseHalfW * flare),
    };
  };

  // Neckerchief clipping silhouette (strictly below chin, dipping into soft V-drape at sternum)
  ctx.save();
  ctx.beginPath();
  const edgeSteps = 18;
  for (let i = 0; i <= edgeSteps; i++) {
    const u = -1 + (2 * i) / edgeSteps;
    const vTop = 0.06 + (1 - u * u) * 0.06;
    const p = neckPt(u, vTop);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let i = 1; i <= 10; i++) {
    const v = 0.06 + (i / 10) * 0.84;
    const p = neckPt(1, v);
    ctx.lineTo(p.x, p.y);
  }
  for (let i = edgeSteps; i >= 0; i--) {
    const u = -1 + (2 * i) / edgeSteps;
    const vBot = 0.84 + Math.pow(1 - Math.abs(u), 1.35) * 0.26;
    const p = neckPt(u, Math.min(1.12, vBot));
    ctx.lineTo(p.x, p.y);
  }
  for (let i = 9; i >= 0; i--) {
    const v = 0.06 + (i / 10) * 0.84;
    const p = neckPt(-1, v);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();

  ctx.strokeStyle = 'rgba(200, 162, 90, 0.52)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.clip();

  // Natural Orb-Weaver Spider Web mapped onto the curved neckerchief surface
  const hubU = yawShift * 0.35;
  const hubV = 0.56;
  const spokes = 22;
  const rings = 13;

  const webPt = (angle: number, radiusNorm: number) => {
    const u = hubU + Math.cos(angle) * radiusNorm * 1.18;
    const v = hubV + Math.sin(angle) * radiusNorm * 0.66;
    return neckPt(Math.max(-1.15, Math.min(1.15, u)), Math.max(0.02, Math.min(1.15, v)));
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const hubScreen = neckPt(hubU, hubV);
  ctx.beginPath();
  for (let s = 0; s < spokes; s++) {
    const a = (s / spokes) * Math.PI * 2;
    const outer = webPt(a, 1.05);
    ctx.moveTo(hubScreen.x, hubScreen.y);
    ctx.lineTo(outer.x, outer.y);
  }
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(200, 162, 90, 0.58)';
  ctx.lineWidth = 0.72;
  ctx.stroke();

  for (let k = 1; k <= rings; k++) {
    const t = Math.pow(k / rings, 1.06);
    const isAccent = k % 4 === 0 || k === rings;

    ctx.beginPath();
    for (let s = 0; s < spokes; s++) {
      const a0 = (s / spokes) * Math.PI * 2;
      const a1 = ((s + 1) / spokes) * Math.PI * 2;
      const aMid = (a0 + a1) * 0.5;

      const p0 = webPt(a0, t);
      const p1 = webPt(a1, t);
      const pCtrl = webPt(aMid, t * (0.89 - 0.03 * t));

      if (s === 0) ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(pCtrl.x, pCtrl.y, p1.x, p1.y);
    }
    ctx.closePath();

    if (isAccent) {
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 1.65;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.74)';
      ctx.lineWidth = 0.82;
      ctx.stroke();
    } else {
      const alpha = (0.36 + 0.30 * (1 - t * 0.42)).toFixed(2);
      ctx.strokeStyle = `rgba(239, 236, 228, ${alpha})`;
      ctx.lineWidth = 0.62;
      ctx.stroke();
    }
  }

  ctx.fillStyle = OCHRE;
  ctx.beginPath();
  ctx.arc(hubScreen.x, hubScreen.y, 2.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

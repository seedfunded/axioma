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

/**
 * 1. True 3D Small Stellated Dodecahedron {5/2, 5}
 */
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

/**
 * 2. Pose-Locked 3D Parametric Möbius Strip
 */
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

/**
 * 3. Bone-Aligned Continuous Square Spiral (Whirling Nested Squares)
 */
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

/**
 * 4. Pose-Aligned 3D Trefoil Torus Knot (2, 3)
 */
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
 * 5. Posture-Adaptive Full-Torso Stacked Infinity Triangle Tessellation
 *    Uses live 4-corner bilinear UV surface mapping (TL, TR, BL, BR) + 3D shoulder
 *    depth foreshortening (zDiff) so the entire stacked triangle tessellation shears,
 *    tilts, twists in 3D perspective, and clings to the user's torso in any posture.
 */
export function drawStackedInfinityTriangles(
  ctx: CanvasRenderingContext2D,
  sL: { x: number; y: number },
  sR: { x: number; y: number },
  hL: { x: number; y: number },
  hR: { x: number; y: number },
  shoulderW: number,
  shoulderZDiff: number,
  motionEnergy: number,
  tSec: number
): void {
  const lerp2 = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });

  // Top edge starts cleanly below the neck facet grid (8% down from shoulder line)
  const topLeft = lerp2(lerp2(sL, sR, 0.06), hL, 0.08);
  const topRight = lerp2(lerp2(sR, sL, 0.06), hR, 0.08);
  const botLeft = lerp2(hL, hR, 0.05);
  const botRight = lerp2(hR, hL, 0.05);

  const yawWarp = Math.max(-0.35, Math.min(0.35, shoulderZDiff * 1.4));

  const mapUV = (uRaw: number, v: number) => {
    const u = Math.max(-0.08, Math.min(1.08, uRaw + yawWarp * uRaw * (1 - uRaw)));
    const ribFlare = Math.sin(v * Math.PI) * 0.04;
    const uFlared = 0.5 + (u - 0.5) * (1 + ribFlare);

    const top = lerp2(topLeft, topRight, uFlared);
    const bot = lerp2(botLeft, botRight, uFlared);
    return lerp2(top, bot, v);
  };

  ctx.save();
  ctx.beginPath();
  const topSteps = 10;
  for (let i = 0; i <= topSteps; i++) {
    const p = mapUV(i / topSteps, 0);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let i = 1; i <= topSteps; i++) {
    const p = mapUV(1, i / topSteps);
    ctx.lineTo(p.x, p.y);
  }
  for (let i = topSteps - 1; i >= 0; i--) {
    const p = mapUV(i / topSteps, 1);
    ctx.lineTo(p.x, p.y);
  }
  for (let i = topSteps - 1; i >= 0; i--) {
    const p = mapUV(0, i / topSteps);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();

  ctx.strokeStyle = 'rgba(200, 162, 90, 0.36)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.clip();

  const torsoH = Math.max(
    shoulderW * 0.9,
    Math.hypot(
      (botLeft.x + botRight.x) * 0.5 - (topLeft.x + topRight.x) * 0.5,
      (botLeft.y + botRight.y) * 0.5 - (topLeft.y + topRight.y) * 0.5
    )
  );
  const cols = 4;
  const du = 1 / cols;
  const rows = Math.max(4, Math.round((torsoH / Math.max(40, shoulderW)) * cols * 1.15));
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
      0.08,
      Math.min(0.24, 0.145 + Math.sin(tSec * 0.9 + phaseOffset) * 0.015 + (1 - shrink) * 0.12)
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
        ctx.lineWidth = 1.65;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(239, 236, 228, 0.74)';
        ctx.lineWidth = 0.82;
        ctx.stroke();
      } else if (l % 2 === 0) {
        const alpha = (0.66 - t * 0.36).toFixed(2);
        ctx.strokeStyle = `rgba(200, 162, 90, ${alpha})`;
        ctx.lineWidth = 0.72 - t * 0.2;
        ctx.stroke();
      } else {
        const alpha = (0.58 - t * 0.34).toFixed(2);
        ctx.strokeStyle = `rgba(239, 236, 228, ${alpha})`;
        ctx.lineWidth = 0.65 - t * 0.2;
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

      const upA = mapUV(uMid, v0);
      const upB = mapUV(uRight, v1);
      const upC = mapUV(uLeft, v1);
      drawDeformedInfinityTri(upA, upB, upC, 1, row * 0.4 + col * 0.3);

      const dnA = mapUV(uMid, v0);
      const dnB = mapUV(uMid + du, v0);
      const dnC = mapUV(uRight, v1);
      drawDeformedInfinityTri(dnA, dnB, dnC, -1, row * 0.4 + col * 0.3 + 1.2);
    }
  }

  ctx.restore();
}

/**
 * 6. Posture-Adaptive Low-Poly Biometric Neck Facet Grid
 *    Cleanly separated below the chin/face (zero overlap with Face Web or Golden Spiral),
 *    following a smooth curved Bezier spine from the jaw/neck top to the sternal notch
 *    with live 3D head-yaw perspective shift so the neck grid bends and twists organically
 *    with every neck and posture movement.
 */
export function drawNeckFacetGrid(
  ctx: CanvasRenderingContext2D,
  neckTop: { x: number; y: number },
  neckBot: { x: number; y: number },
  shoulderW: number,
  shAngle: number,
  headRollRad: number,
  headYawRad: number
): void {
  const vecX = neckBot.x - neckTop.x;
  const vecY = neckBot.y - neckTop.y;
  const rawLen = Math.hypot(vecX, vecY);
  if (rawLen < 12) return;

  const ctrlX = (neckTop.x + neckBot.x) * 0.5 - Math.sin(headRollRad) * rawLen * 0.14;
  const ctrlY = (neckTop.y + neckBot.y) * 0.5;

  const evalSpine = (t: number) => {
    const omt = 1 - t;
    return {
      x: omt * omt * neckTop.x + 2 * omt * t * ctrlX + t * t * neckBot.x,
      y: omt * omt * neckTop.y + 2 * omt * t * ctrlY + t * t * neckBot.y,
    };
  };

  const evalNormal = (t: number) => {
    const eps = 0.02;
    const a = evalSpine(Math.max(0, t - eps));
    const b = evalSpine(Math.min(1, t + eps));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.max(1e-4, Math.hypot(dx, dy));
    const nx = dy / l;
    const ny = -dx / l;
    const sRx = Math.cos(shAngle);
    const sRy = Math.sin(shAngle);
    const blend = t * 0.45;
    const rx = nx * (1 - blend) + sRx * blend;
    const ry = ny * (1 - blend) + sRy * blend;
    const rl = Math.max(1e-4, Math.hypot(rx, ry));
    return { x: rx / rl, y: ry / rl };
  };

  const yawShift = Math.max(-0.42, Math.min(0.42, Math.sin(headYawRad) * 0.55));
  const neckHalfWBase = shoulderW * 0.145;

  const pt = (t: number, sideNorm: number) => {
    const c = evalSpine(t);
    const n = evalNormal(t);
    const flare = t < 0.7 ? 1.0 + t * 0.12 : 1.08 + (t - 0.7) * 1.45;
    const shifted = sideNorm === 0 ? yawShift * (1 - t * 0.55) : sideNorm;
    const dist = shifted * neckHalfWBase * flare;
    return {
      x: c.x + n.x * dist,
      y: c.y + n.y * dist,
    };
  };

  const v = [
    pt(0.0, -0.92),
    pt(0.0, 0.0),
    pt(0.0, 0.92),

    pt(0.35, -0.96),
    pt(0.36, 0.0),
    pt(0.35, 0.96),

    pt(0.70, -1.04),
    pt(0.72, 0.0),
    pt(0.70, 1.04),

    pt(1.0, -1.35),
    pt(1.0, -0.52),
    pt(1.0, 0.52),
    pt(1.0, 1.35),
  ];

  const edges: [number, number][] = [
    [0, 1], [1, 2],
    [0, 3], [1, 3], [1, 4], [1, 5], [2, 5],
    [3, 4], [4, 5],
    [3, 6], [3, 7], [4, 6], [4, 7], [4, 8], [5, 7], [5, 8],
    [6, 7], [7, 8],
    [6, 9], [6, 10], [7, 10], [7, 11], [8, 11], [8, 12],
    [9, 10], [10, 11], [11, 12],
  ];

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  for (const [a, b] of edges) {
    ctx.moveTo(v[a].x, v[a].y);
    ctx.lineTo(v[b].x, v[b].y);
  }
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(239, 236, 228, 0.88)';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  for (const node of v) {
    ctx.fillStyle = '#0C0D0E';
    ctx.beginPath();
    ctx.arc(node.x, node.y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.arc(node.x, node.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

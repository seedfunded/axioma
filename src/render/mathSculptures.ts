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
 * 1. True 3D Small Stellated Dodecahedron {5/2, 5} (Kepler-Poinsot Star Polyhedron)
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

  // Subtle outer meridian halo ring framing the polyhedron
  ctx.strokeStyle = 'rgba(200, 162, 90, 0.26)';
  ctx.lineWidth = 0.75;
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.04, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Back star edges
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

  // Front star edges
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

  // 12 precision star-tip apexes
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
 *    Stays gracefully aligned to `axisAngle` (e.g. horizontal across torso or along forearm)
 *    while animating the topological phase smoothly around the loop.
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

  // Compute in local frame (X = along axisAngle, Y = perpendicular), then rotate by axisAngle
  const cosA = Math.cos(axisAngle);
  const sinA = Math.sin(axisAngle);

  const projectMobius = (u: number, vNorm: number) => {
    const uShift = u + phase;
    const v = vNorm * halfWidth;
    const halfU = uShift * 0.5;
    const r = majorR + v * Math.cos(halfU);
    // Horizontal loop in X-Z plane tilted gracefully so the 180-deg twist is unmistakably visible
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

  // Ruled transverse cross-ribs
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

  // Longitudinal topological strands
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
  // Gently breathes around the bone's natural orientation so it stays aligned to the arm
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
 * 5. Infinity Triangle Loops (Whirling Inscribed Equilateral Triangles)
 *    Every inner triangle's vertices lie exactly on the edges of its parent triangle,
 *    creating a crisp, mathematically exact infinite triangular vortex covering the full torso.
 */
export function drawInfinityTriangleLoops(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  baseAngle: number,
  tSec: number
): void {
  const layers = 22;
  const alpha = 0.115;
  const shrink = Math.sin(Math.PI / 3) / Math.sin(Math.PI / 3 + alpha);
  const startAngle = baseAngle - Math.PI / 2 + Math.sin(tSec * 0.35) * 0.08;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'miter';

  let r = outerRadius;
  let angle = startAngle;

  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);

    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = angle + (k * Math.PI * 2) / 3;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();

    if (i === 0) {
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(239, 236, 228, 0.90)';
      ctx.lineWidth = 1.15;
      ctx.stroke();
    } else if (i % 4 === 0) {
      const aVal = (0.82 - t * 0.45).toFixed(2);
      ctx.strokeStyle = `rgba(200, 162, 90, ${aVal})`;
      ctx.lineWidth = 0.95 - t * 0.25;
      ctx.stroke();
    } else {
      const aVal = (0.72 - t * 0.46).toFixed(2);
      ctx.strokeStyle = `rgba(239, 236, 228, ${aVal})`;
      ctx.lineWidth = 0.8 - t * 0.25;
      ctx.stroke();
    }

    r *= shrink;
    angle += alpha;
  }

  ctx.fillStyle = OCHRE;
  ctx.beginPath();
  ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 6. Clean Low-Poly Biometric Neck Facet Grid
 *    Crisp white architectural facets with bright circular vertex dots locked from
 *    jaw/chin down to the collarbone yoke.
 */
export function drawNeckFacetGrid(
  ctx: CanvasRenderingContext2D,
  chin: { x: number; y: number },
  shMid: { x: number; y: number },
  shoulderW: number,
  shAngle: number
): void {
  const neckVecX = shMid.x - chin.x;
  const neckVecY = shMid.y - chin.y;
  const neckLen = Math.max(shoulderW * 0.18, Math.hypot(neckVecX, neckVecY));

  const downX = neckVecX / Math.max(1, Math.hypot(neckVecX, neckVecY));
  const downY = neckVecY / Math.max(1, Math.hypot(neckVecX, neckVecY));
  const rightX = Math.cos(shAngle);
  const rightY = Math.sin(shAngle);

  const pt = (alongFrac: number, sideFrac: number) => ({
    x: chin.x + downX * (neckLen * alongFrac) + rightX * (shoulderW * sideFrac),
    y: chin.y + downY * (neckLen * alongFrac) + rightY * (shoulderW * sideFrac),
  });

  const v = [
    pt(0.02, -0.13),
    pt(0.0, 0.0),
    pt(0.02, 0.13),

    pt(0.42, -0.145),
    pt(0.46, 0.0),
    pt(0.42, 0.145),

    pt(0.88, -0.24),
    pt(0.94, -0.11),
    pt(1.0, 0.0),
    pt(0.94, 0.11),
    pt(0.88, 0.24),
  ];

  const edges: [number, number][] = [
    [0, 1], [1, 2],
    [0, 3], [1, 3], [1, 4], [1, 5], [2, 5],
    [3, 4], [4, 5],
    [3, 6], [3, 7], [4, 7], [4, 8], [4, 9], [5, 9], [5, 10],
    [6, 7], [7, 8], [8, 9], [9, 10],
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

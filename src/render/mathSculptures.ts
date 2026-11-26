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
  // Rotate Y
  const cY = Math.cos(ay); const sY = Math.sin(ay);
  const x1 = x * cY - z * sY;
  const z1 = x * sY + z * cY;
  // Rotate X
  const cX = Math.cos(ax); const sX = Math.sin(ax);
  const y2 = y * cX - z1 * sX;
  const z2 = y * sX + z1 * cX;
  // Rotate Z
  const cZ = Math.cos(az); const sZ = Math.sin(az);
  return [x1 * cZ - y2 * sZ, x1 * sZ + y2 * cZ, z2];
}

// Precompute exact Small Stellated Dodecahedron {5/2, 5} topology:
// 12 vertices of the icosahedron connected by the 30 star-edges of length 2*phi (pentagrammic faces)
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

// Star edges connect pairs of vertices at Euclidean distance ~ 2*phi / sqrt(1 + phi^2) ≈ 1.7013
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
  const ay = tSec * 0.36 + yawOffset;
  const ax = 0.35 + Math.sin(tSec * 0.25) * 0.16;
  const az = rollOffset;
  const cam = 3.4;

  const proj = SSD_VERTS.map(([vx, vy, vz]) => {
    const [rx, ry, rz] = rotate3D(vx, vy, vz, ax, ay, az);
    const p = cam / (cam - rz);
    return { x: cx + rx * radius * p, y: cy + ry * radius * p, z: rz, p };
  });

  ctx.save();
  ctx.lineCap = 'round';

  // Back star edges (subtle warm ochre depth)
  ctx.strokeStyle = 'rgba(200, 162, 90, 0.30)';
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  for (const [a, b] of SSD_EDGES) {
    if ((proj[a].z + proj[b].z) * 0.5 < 0) {
      ctx.moveTo(proj[a].x, proj[a].y);
      ctx.lineTo(proj[b].x, proj[b].y);
    }
  }
  ctx.stroke();

  // Front star edges (crisp ivory over obsidian halo)
  ctx.beginPath();
  for (const [a, b] of SSD_EDGES) {
    if ((proj[a].z + proj[b].z) * 0.5 >= 0) {
      ctx.moveTo(proj[a].x, proj[a].y);
      ctx.lineTo(proj[b].x, proj[b].y);
    }
  }
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 2.1;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(239, 236, 228, 0.86)';
  ctx.lineWidth = 0.95;
  ctx.stroke();

  // 12 precision star-tip apexes
  for (const pt of proj) {
    const front = pt.z >= 0;
    ctx.fillStyle = front ? OCHRE : 'rgba(200, 162, 90, 0.42)';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, front ? 2.3 * pt.p : 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 2. True 3D Parametric Möbius Strip (non-orientable ruled topological surface)
 */
export function drawMobiusStrip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  majorR: number,
  halfWidth: number,
  tSec: number,
  tiltZ = 0
): void {
  const uSteps = 64;
  const vLines = [-1, -0.5, 0, 0.5, 1];
  const ax = 1.08 + Math.sin(tSec * 0.3) * 0.14;
  const ay = tSec * 0.28;
  const cam = 4.2;

  const projectMobius = (u: number, vNorm: number) => {
    const v = vNorm * halfWidth;
    const halfU = u * 0.5;
    const r = majorR + v * Math.cos(halfU);
    const x = (r * Math.cos(u)) / majorR;
    const y = (r * Math.sin(u)) / majorR;
    const z = (v * Math.sin(halfU)) / majorR;
    const [rx, ry, rz] = rotate3D(x, y, z, ax, ay, tiltZ);
    const p = cam / (cam - rz);
    return { x: cx + rx * majorR * p, y: cy + ry * majorR * p, z: rz };
  };

  ctx.save();
  ctx.lineCap = 'round';

  // Ruled transverse cross-ribs (shows the signature 180-degree topological twist)
  ctx.strokeStyle = 'rgba(92, 155, 138, 0.36)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < uSteps; i += 2) {
    const u = (i / uSteps) * Math.PI * 2;
    const a = projectMobius(u, -1);
    const b = projectMobius(u, 1);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();

  // Longitudinal topological strands (boundary edges highlighted in ochre, center in ivory)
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
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.84)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else if (isCenter) {
      ctx.strokeStyle = 'rgba(239, 236, 228, 0.62)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(92, 155, 138, 0.38)';
      ctx.lineWidth = 0.65;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * 3. Continuous Square Spiral (Whirling Nested Squares — recursive architectural vortex)
 */
export function drawContinuousSquareSpiral(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerSize: number,
  tSec: number,
  direction = 1
): void {
  const layers = 15;
  const stepAngle = 0.145 * direction; // ~8.3° per nested square
  const shrink = 1 / (Math.cos(Math.abs(stepAngle)) + Math.sin(Math.abs(stepAngle)));
  const baseRot = tSec * 0.16 * direction;

  ctx.save();
  ctx.translate(cx, cy);

  let size = outerSize;
  let angle = baseRot;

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
      ctx.strokeStyle = 'rgba(200, 162, 90, 0.82)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else {
      const alpha = (0.72 - t * 0.42).toFixed(2);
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

  // Tiny center singularity dot
  ctx.fillStyle = IVORY;
  ctx.beginPath();
  ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 4. 3D Trefoil Torus Knot (2, 3) — sleek double-rail topological knot
 */
export function drawTrefoilKnot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  tSec: number,
  phase = 0
): void {
  const steps = 96;
  const ax = 0.62 + Math.sin(tSec * 0.35 + phase) * 0.2;
  const ay = tSec * 0.42 + phase;
  const cam = 4.0;

  const evalKnot = (t: number, radialScale: number) => {
    const x = (Math.sin(t) + 2 * Math.sin(2 * t)) * 0.33 * radialScale;
    const y = (Math.cos(t) - 2 * Math.cos(2 * t)) * 0.33 * radialScale;
    const z = -Math.sin(3 * t) * 0.34 * radialScale;
    const [rx, ry, rz] = rotate3D(x, y, z, ax, ay, 0);
    const p = cam / (cam - rz);
    return { x: cx + rx * radius * p, y: cy + ry * radius * p };
  };

  ctx.save();
  ctx.lineCap = 'round';

  // Delicate cross-rungs connecting inner & outer knot rails
  ctx.strokeStyle = 'rgba(200, 162, 90, 0.32)';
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

  // Outer & inner topological rails
  for (const [scale, color, width] of [
    [1.12, CELADON, 1.0],
    [0.88, 'rgba(239, 236, 228, 0.72)', 0.85],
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

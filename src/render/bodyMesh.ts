import type { ArmPoseMetrics, FaceMetrics, Vec2, VideoViewport } from '../types';

const IVORY = '#EFECE4';
const OCHRE = '#C8A25A';
const HALO = 'rgba(12, 13, 14, 0.58)';

function proj(pt: { x: number; y: number }, vp: VideoViewport): Vec2 {
  return {
    x: vp.dx + pt.x * vp.drawW,
    y: vp.dy + pt.y * vp.drawH,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPt(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function inFrame(p: { x: number; y: number } | undefined): boolean {
  return !!p && p.x >= -0.25 && p.x <= 1.25 && p.y >= -0.25 && p.y <= 1.35;
}

/**
 * Generates a structured multi-ring triangulated surface mesh along an anatomical limb
 * (e.g., upper arm or forearm) with realistic organic tapering so it matches the
 * sculptural density of the face and hand Delaunay meshes instead of a stick figure.
 */
function buildLimbMesh(
  start: Vec2,
  end: Vec2,
  widthProfile: number[],
  edges: [Vec2, Vec2][],
  nodes: Vec2[]
): void {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 12) return;

  // Unit perpendicular normal
  const nx = -dy / len;
  const ny = dx / len;

  const rings: Vec2[][] = [];
  const count = widthProfile.length;

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const center = lerpPt(start, end, t);
    const halfW = widthProfile[i];

    const left: Vec2 = { x: center.x - nx * halfW, y: center.y - ny * halfW };
    const midL: Vec2 = { x: center.x - nx * halfW * 0.42, y: center.y - ny * halfW * 0.42 };
    const midR: Vec2 = { x: center.x + nx * halfW * 0.42, y: center.y + ny * halfW * 0.42 };
    const right: Vec2 = { x: center.x + nx * halfW, y: center.y + ny * halfW };

    const ring = [left, midL, midR, right];
    rings.push(ring);
    nodes.push(...ring);

    // Cross-sectional rib
    for (let c = 0; c < ring.length - 1; c++) {
      edges.push([ring[c], ring[c + 1]]);
    }
  }

  // Longitudinal contours + alternating geodesic diagonals
  for (let r = 0; r < rings.length - 1; r++) {
    const curr = rings[r];
    const next = rings[r + 1];
    for (let c = 0; c < curr.length; c++) {
      edges.push([curr[c], next[c]]);
      if (c < curr.length - 1) {
        if ((r + c) % 2 === 0) {
          edges.push([curr[c], next[c + 1]]);
        } else {
          edges.push([curr[c + 1], next[c]]);
        }
      }
    }
  }
}

/**
 * Generates a structured anatomical torso & ribcage geodesic lattice from shoulders to hips,
 * plus a neck/clavicle yoke bridging up to the jawline/chin.
 */
function buildTorsoAndNeckMesh(
  lShoulder: Vec2,
  rShoulder: Vec2,
  lHip: Vec2,
  rHip: Vec2,
  neckTop: Vec2 | null,
  shoulderWidth: number,
  edges: [Vec2, Vec2][],
  nodes: Vec2[]
): void {
  // 1. Torso 5-row x 5-col structured anatomical mesh with subtle ribcage/waist contour
  const rows = 5;
  const cols = 5;
  const grid: Vec2[][] = [];

  for (let r = 0; r < rows; r++) {
    const ty = r / (rows - 1);
    const leftEdge = lerpPt(lShoulder, lHip, ty);
    const rightEdge = lerpPt(rShoulder, rHip, ty);

    // Subtle organic broadening at deltoids/chest and gentle taper toward waist
    const flare =
      r === 0 ? 1.06 : r === 1 ? 1.03 : r === 2 ? 0.96 : r === 3 ? 0.93 : 0.95;
    const mid = lerpPt(leftEdge, rightEdge, 0.5);
    const adjL = lerpPt(mid, leftEdge, flare);
    const adjR = lerpPt(mid, rightEdge, flare);

    const rowPts: Vec2[] = [];
    for (let c = 0; c < cols; c++) {
      const tx = c / (cols - 1);
      const pt = lerpPt(adjL, adjR, tx);
      // Slight sternum / clavicle arch on upper rows
      if (r === 0 && c === 2) {
        pt.y += shoulderWidth * 0.04;
      }
      rowPts.push(pt);
      nodes.push(pt);
    }
    grid.push(rowPts);
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c < cols - 1) edges.push([grid[r][c], grid[r][c + 1]]);
      if (r < rows - 1) {
        edges.push([grid[r][c], grid[r + 1][c]]);
        if (c < cols - 1) {
          if ((r + c) % 2 === 0) {
            edges.push([grid[r][c], grid[r + 1][c + 1]]);
          } else {
            edges.push([grid[r][c + 1], grid[r + 1][c]]);
          }
        }
      }
    }
  }

  // 2. Neck & trapezius collar mesh bridging head to clavicles
  if (neckTop) {
    const sternum = grid[0][2];
    const neckHalfW = shoulderWidth * 0.16;
    const neckDirX = sternum.x - neckTop.x;
    const neckDirY = sternum.y - neckTop.y;
    const neckLen = Math.hypot(neckDirX, neckDirY);

    if (neckLen > 8) {
      const nx = -neckDirY / neckLen;
      const ny = neckDirX / neckLen;

      const midNeck = lerpPt(neckTop, sternum, 0.52);
      const topL: Vec2 = { x: neckTop.x - nx * neckHalfW * 0.85, y: neckTop.y - ny * neckHalfW * 0.85 };
      const topR: Vec2 = { x: neckTop.x + nx * neckHalfW * 0.85, y: neckTop.y + ny * neckHalfW * 0.85 };
      const midL: Vec2 = { x: midNeck.x - nx * neckHalfW, y: midNeck.y - ny * neckHalfW };
      const midR: Vec2 = { x: midNeck.x + nx * neckHalfW, y: midNeck.y + ny * neckHalfW };

      nodes.push(topL, neckTop, topR, midL, midNeck, midR);

      // Neck cylinder triangles
      edges.push(
        [topL, neckTop], [neckTop, topR],
        [midL, midNeck], [midNeck, midR],
        [topL, midL], [neckTop, midNeck], [topR, midR],
        [topL, midNeck], [topR, midNeck],
        // Trapezius slope into clavicle/shoulder yoke
        [midL, grid[0][1]], [midL, grid[0][2]], [midNeck, grid[0][2]],
        [midR, grid[0][2]], [midR, grid[0][3]],
        [midL, grid[0][0]], [midR, grid[0][4]]
      );
    }
  }
}

/**
 * Renders the full anatomical body, neck, torso, upper-arm, and forearm triangulated mesh
 * in the exact refined architectural drafting style of the face and hand meshes.
 */
export function renderAnatomicalBodyMesh(
  ctx: CanvasRenderingContext2D,
  vp: VideoViewport,
  pose: ArmPoseMetrics,
  face: FaceMetrics,
  opacity = 0.88
): void {
  if (!pose.detected || pose.landmarks.length < 25) return;
  const lm = pose.landmarks;

  const p11 = inFrame(lm[11]) ? proj(lm[11], vp) : null;
  const p12 = inFrame(lm[12]) ? proj(lm[12], vp) : null;
  const p13 = inFrame(lm[13]) ? proj(lm[13], vp) : null;
  const p14 = inFrame(lm[14]) ? proj(lm[14], vp) : null;
  const p15 = inFrame(lm[15]) ? proj(lm[15], vp) : null;
  const p16 = inFrame(lm[16]) ? proj(lm[16], vp) : null;
  const p23 = inFrame(lm[23]) ? proj(lm[23], vp) : null;
  const p24 = inFrame(lm[24]) ? proj(lm[24], vp) : null;

  if (!p11 || !p12) return;

  const shoulderWidth = Math.max(48, Math.hypot(p12.x - p11.x, p12.y - p11.y));

  // Estimate hips if below webcam crop so torso mesh extends cleanly to bottom edge
  const estLHip: Vec2 = p23 ?? { x: p11.x + shoulderWidth * 0.08, y: p11.y + shoulderWidth * 1.35 };
  const estRHip: Vec2 = p24 ?? { x: p12.x - shoulderWidth * 0.08, y: p12.y + shoulderWidth * 1.35 };

  // Chin anchor from face mesh if detected, otherwise pose mouth midpoint
  let neckTop: Vec2 | null = null;
  if (face.detected && face.landmarks[152]) {
    neckTop = proj(face.landmarks[152], vp);
  } else if (inFrame(lm[9]) && inFrame(lm[10])) {
    const mL = proj(lm[9], vp);
    const mR = proj(lm[10], vp);
    neckTop = { x: (mL.x + mR.x) * 0.5, y: (mL.y + mR.y) * 0.5 + shoulderWidth * 0.1 };
  }

  const edges: [Vec2, Vec2][] = [];
  const nodes: Vec2[] = [];

  // 1. Torso & neck geodesic lattice
  buildTorsoAndNeckMesh(p11, p12, estLHip, estRHip, neckTop, shoulderWidth, edges, nodes);

  // 2. Left & Right Upper Arms (deltoid -> bicep -> elbow)
  const upperProfile = [
    shoulderWidth * 0.165,
    shoulderWidth * 0.155,
    shoulderWidth * 0.145,
    shoulderWidth * 0.132,
    shoulderWidth * 0.12,
  ];
  const forearmProfile = [
    shoulderWidth * 0.122,
    shoulderWidth * 0.118,
    shoulderWidth * 0.102,
    shoulderWidth * 0.088,
    shoulderWidth * 0.078,
  ];

  if (p13) {
    buildLimbMesh(p11, p13, upperProfile, edges, nodes);
    if (p15) buildLimbMesh(p13, p15, forearmProfile, edges, nodes);
  }
  if (p14) {
    buildLimbMesh(p12, p14, upperProfile, edges, nodes);
    if (p16) buildLimbMesh(p14, p16, forearmProfile, edges, nodes);
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Dual-pass crisp architectural mesh strokes
  ctx.beginPath();
  for (const [a, b] of edges) {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }

  ctx.strokeStyle = HALO;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  ctx.strokeStyle = `rgba(239, 236, 228, ${(opacity * 0.42).toFixed(2)})`;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Delicate architectural vertices
  ctx.fillStyle = `rgba(239, 236, 228, ${(opacity * 0.85).toFixed(2)})`;
  for (const n of nodes) {
    ctx.beginPath();
    ctx.arc(n.x, n.y, 1.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Highlight anatomical primary joints (shoulders, elbows, wrists) with warm ochre rings
  const majorJoints = [p11, p12, p13, p14, p15, p16].filter((j): j is Vec2 => j !== null);
  for (const j of majorJoints) {
    ctx.fillStyle = '#0C0D0E';
    ctx.beginPath();
    ctx.arc(j.x, j.y, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = OCHRE;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.arc(j.x, j.y, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

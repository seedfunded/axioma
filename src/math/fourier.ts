import type { Vec2 } from '../types';

export interface EpicycleTerm {
  freq: number;
  amp: number;
  phase: number;
  re: number;
  im: number;
}

/**
 * Resamples a 2D polyline to N evenly spaced points, returning both the
 * centroid (for exact multi-stroke spatial placement) and centered offsets.
 */
export function resampleWithCenter(
  points: Vec2[],
  targetCount = 72
): { center: Vec2; centered: Vec2[] } | null {
  if (points.length < 4) return null;

  const dists: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    total += Math.hypot(dx, dy);
    dists.push(total);
  }
  if (total < 1e-4) return null;

  const resampled: Vec2[] = [];
  let seg = 0;
  for (let k = 0; k < targetCount; k++) {
    const targetDist = (k / targetCount) * total;
    while (seg < dists.length - 2 && dists[seg + 1] < targetDist) {
      seg++;
    }
    const segLen = Math.max(1e-6, dists[seg + 1] - dists[seg]);
    const t = (targetDist - dists[seg]) / segLen;
    resampled.push({
      x: points[seg].x + t * (points[seg + 1].x - points[seg].x),
      y: points[seg].y + t * (points[seg + 1].y - points[seg].y),
    });
  }

  let cx = 0;
  let cy = 0;
  for (const p of resampled) {
    cx += p.x;
    cy += p.y;
  }
  cx /= resampled.length;
  cy /= resampled.length;

  return {
    center: { x: cx, y: cy },
    centered: resampled.map((p) => ({ x: p.x - cx, y: p.y - cy })),
  };
}

/**
 * Resamples a 2D polyline to N evenly spaced points centered around (0, 0).
 */
export function resampleCentered(points: Vec2[], targetCount = 96): Vec2[] {
  const res = resampleWithCenter(points, targetCount);
  return res ? res.centered : [];
}

/**
 * Computes the complex Discrete Fourier Transform X_k = (1/N) * sum(z_n * e^(-i 2pi k n / N))
 * sorted by descending amplitude so the largest epicycles render first.
 */
export function computeComplexDFT(points: Vec2[]): EpicycleTerm[] {
  const N = points.length;
  if (N === 0) return [];

  const terms: EpicycleTerm[] = [];
  const half = Math.floor(N / 2);

  for (let kRaw = 0; kRaw < N; kRaw++) {
    const freq = kRaw <= half ? kRaw : kRaw - N;
    let re = 0;
    let im = 0;
    for (let n = 0; n < N; n++) {
      const phi = (2 * Math.PI * freq * n) / N;
      const cos = Math.cos(phi);
      const sin = Math.sin(phi);
      // (x + iy)(cos - i sin)
      re += points[n].x * cos + points[n].y * sin;
      im += points[n].y * cos - points[n].x * sin;
    }
    re /= N;
    im /= N;
    terms.push({
      freq,
      re,
      im,
      amp: Math.hypot(re, im),
      phase: Math.atan2(im, re),
    });
  }

  terms.sort((a, b) => b.amp - a.amp);
  return terms;
}

/**
 * Generates a built-in trefoil/lemniscate preset so Epicycles are alive immediately.
 */
export function buildPresetCurve(kind: 'trefoil' | 'lemniscate' = 'trefoil', count = 96): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    if (kind === 'trefoil') {
      const x = (Math.sin(t) + 2 * Math.sin(2 * t)) * 0.065;
      const y = (Math.cos(t) - 2 * Math.cos(2 * t)) * 0.065;
      pts.push({ x, y });
    } else {
      const denom = 1 + Math.sin(t) * Math.sin(t);
      const x = (0.22 * Math.cos(t)) / denom;
      const y = (0.22 * Math.sin(t) * Math.cos(t)) / denom;
      pts.push({ x, y });
    }
  }
  return pts;
}

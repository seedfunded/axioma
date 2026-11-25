import type { Vec2 } from '../types';

export interface LissajousParams {
  a: number;
  b: number;
  delta: number;
  scale: number;
}

export interface RoseParams {
  n: number;
  d: number;
  rotation: number;
  scale: number;
}

/**
 * Computes normalized Lissajous curve points:
 * x(t) = sin(a*t + delta), y(t) = sin(b*t)
 */
export function sampleLissajous(params: LissajousParams, steps = 360): Vec2[] {
  const pts: Vec2[] = [];
  const { a, b, delta } = params;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    pts.push({
      x: Math.sin(a * t + delta),
      y: Math.sin(b * t),
    });
  }
  return pts;
}

/**
 * Computes Rhodonea (Rose) curve points:
 * r(theta) = cos((n / d) * theta)
 */
export function sampleRose(params: RoseParams, steps = 420): Vec2[] {
  const pts: Vec2[] = [];
  const { n, d, rotation } = params;
  const k = n / d;
  const maxTheta = Math.PI * 2 * d;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * maxTheta;
    const r = Math.cos(k * theta);
    const angle = theta + rotation;
    pts.push({
      x: r * Math.cos(angle),
      y: r * Math.sin(angle),
    });
  }
  return pts;
}

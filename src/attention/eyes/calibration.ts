import type { Point } from '../../world/mapping.ts'

export interface Sample { features: number[]; at: Point }

export interface Calibration {
  mean: number[]
  /** One row of weights for x and one for y. */
  weights: [number[], number[]]
  centre: Point
}

/** Where the dots go, as shares of the window. The last four are not on the grid, so they give an honest error. */
export const DOTS: Point[] = [
  { x: 0.5, y: 0.5 }, { x: 0.07, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.93, y: 0.1 }, { x: 0.93, y: 0.5 },
  { x: 0.93, y: 0.9 }, { x: 0.5, y: 0.9 }, { x: 0.07, y: 0.9 }, { x: 0.07, y: 0.5 },
  { x: 0.28, y: 0.3 }, { x: 0.72, y: 0.3 }, { x: 0.72, y: 0.7 }, { x: 0.28, y: 0.7 },
]
export const GRID_DOTS = 9

/**
 * Ridge regression. The penalty matters: during calibration the head barely moves, and
 * without it the fit would invent a huge effect for the little it does move.
 */
export function fit(samples: Sample[], penalty = 0.02): Calibration {
  const n = samples.length
  const size = samples[0].features.length
  const mean = Array.from({ length: size }, (_, j) => samples.reduce((s, x) => s + x.features[j], 0) / n)
  const centre = { x: samples.reduce((s, p) => s + p.at.x, 0) / n, y: samples.reduce((s, p) => s + p.at.y, 0) / n }
  const rows = samples.map((s) => s.features.map((f, j) => f - mean[j]))
  const a = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0) / n + (i === j ? penalty : 0)))
  const b = (axis: 'x' | 'y') => Array.from({ length: size }, (_, i) => rows.reduce((s, r, k) => s + r[i] * (samples[k].at[axis] - centre[axis]), 0) / n)
  return { mean, centre, weights: [solve(a, b('x')), solve(a, b('y'))] }
}

export function predict({ mean, weights, centre }: Calibration, features: number[]): Point {
  const along = (w: number[]) => w.reduce((s, x, i) => s + x * (features[i] - mean[i]), 0)
  return { x: centre.x + along(weights[0]), y: centre.y + along(weights[1]) }
}

/** The typical miss, in pixels, on dots the fit has not seen. */
export function errorOf(calibration: Calibration, samples: Sample[]): number {
  const misses = samples.map((s) => {
    const p = predict(calibration, s.features)
    return Math.hypot(p.x - s.at.x, p.y - s.at.y)
  }).sort((p, q) => p - q)
  return misses[Math.floor(misses.length / 2)] ?? Infinity
}

function solve(matrix: number[][], vector: number[]): number[] {
  const m = matrix.map((row, i) => [...row, vector[i]])
  const n = m.length
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r
    ;[m[c], m[best]] = [m[best], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const k = m[r][c] / m[c][c]
      for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

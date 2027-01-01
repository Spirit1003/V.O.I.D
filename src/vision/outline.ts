import { contours } from 'd3-contour'
import type { Point, Rect } from '../world/mapping.ts'

export interface Mask {
  /** Foreground confidence, 0 to 1, row by row. */
  data: Float32Array
  w: number
  h: number
}

export interface Outline {
  /** Tight box in normalised frame coordinates. */
  box: Rect
  /** Outer boundary, normalised to the box. */
  points: Point[]
  /** For each of PROFILE_ROWS rows from top to bottom, where the object starts and ends across the box. */
  profile: { left: number[]; right: number[] }
  /** Marks the chosen object only, at reduced resolution. */
  region: { on: Uint8Array; w: number; h: number }
}

export const PROFILE_ROWS = 48
const GRID = 240

/** Finds the one connected object under the gaze. Null when the mask is not usable. */
export function traceOutline(mask: Mask, seed: Point): Outline | null {
  const k = Math.min(1, GRID / Math.max(mask.w, mask.h))
  const w = Math.max(8, Math.round(mask.w * k))
  const h = Math.max(8, Math.round(mask.h * k))
  const grid = shrink(mask, w, h)
  const on = flood(grid, w, h, seed)
  if (!on) return null

  let [x0, y0, x1, y1, area] = [w, h, -1, -1, 0]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!on[y * w + x]) continue
      area++
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
  }
  const share = area / (w * h)
  // Tiny specks and masks that swallow the whole scene are failures, not objects.
  if (share < 0.002 || share > 0.88 || x1 - x0 < 3 || y1 - y0 < 3) return null

  const box: Rect = { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }
  const inBox = (x: number, y: number): Point => ({ x: clamp((x / w - box.x) / box.w), y: clamp((y / h - box.y) / box.h) })

  // A blank border closes the outline of an object that runs off the edge of the frame.
  const padded = new Float64Array((w + 2) * (h + 2))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x]) padded[(y + 1) * (w + 2) + x + 1] = grid[y * w + x]
  const shape = contours().size([w + 2, h + 2]).thresholds([0.5])(padded as unknown as number[])[0]
  const ring = shape?.coordinates.map((polygon) => polygon[0]).sort((a, b) => b.length - a.length)[0]
  if (!ring || ring.length < 8) return null

  return { box, points: soften(ring.map(([x, y]) => inBox(x - 1, y - 1))), profile: profileOf(on, w, x0, y0, x1, y1), region: { on, w, h } }
}

/**
 * How much of a mask is undecided, compared with the object it found. A real edge is a thin
 * line of doubt. A guess is doubtful all over, or finds pieces everywhere.
 */
export function doubtOf({ data, w, h }: Mask, { region }: Outline): number {
  let [inside, unsure] = [0, 0]
  for (let y = 0; y < h; y += 2) {
    const row = Math.floor((y * region.h) / h) * region.w
    for (let x = 0; x < w; x += 2) {
      const v = data[y * w + x]
      if (region.on[row + Math.floor((x * region.w) / w)]) inside++
      if (v > 0.2 && v < 0.8) unsure++
    }
  }
  return inside ? unsure / inside : Infinity
}

/** Measured on 90 looks at the demo pictures: clean cuts stay below 0.13, blobs and half objects start at 0.16. */
export const DOUBTFUL = 0.15

export type FrameShape = 'circle' | 'square'

/** The size is the height of the frame, as a share of the picture's height. It slides to stay inside the picture. */
export function frameBox(seed: Point, aspect: number, size: number): Rect {
  const h = Math.min(1, size, aspect)
  const w = h / aspect
  return { x: clamp(seed.x - w / 2, 0, 1 - w), y: clamp(seed.y - h / 2, 0, 1 - h), w, h }
}

/** A circle or a square placed by hand, for one part of something, or for things without a clear edge. */
export const frameOutline = (shape: FrameShape, seed: Point, aspect: number, size: number): Outline =>
  rounded(frameBox(seed, aspect, size), aspect, shape === 'circle' ? 2 : 12)

/** The whole picture, for one that should not be cut. */
export const wholeOutline = (aspect: number): Outline => rounded({ x: 0, y: 0, w: 1, h: 1 }, aspect, 40)

/** A rounded region around the gaze, for when segmentation is unavailable or finds nothing. */
export function fallbackOutline(seed: Point, aspect: number): Outline {
  const h = 0.52
  const w = Math.min(0.6, (h * 0.86) / aspect)
  return rounded({ x: clamp(seed.x - w / 2, 0, 1 - w), y: clamp(seed.y - h / 2, 0, 1 - h), w, h }, aspect, 4)
}

/** A superellipse filling a box: 2 is an ellipse, and higher powers get closer to a rectangle. */
function rounded(box: Rect, aspect: number, power: number): Outline {
  const n = 144
  const points = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    const bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / power)
    return { x: 0.5 + bend(Math.cos(a)) / 2, y: 0.5 + bend(Math.sin(a)) / 2 }
  })
  const gw = 160
  const gh = Math.max(1, Math.round(gw / aspect))
  const on = new Uint8Array(gw * gh)
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const u = Math.abs(((x + 0.5) / gw - box.x) / box.w - 0.5) * 2
      const v = Math.abs(((y + 0.5) / gh - box.y) / box.h - 0.5) * 2
      if (u ** power + v ** power <= 1) on[y * gw + x] = 1
    }
  }
  const reach = Array.from({ length: PROFILE_ROWS }, (_, r) => (1 - Math.abs(((r + 0.5) / PROFILE_ROWS) * 2 - 1) ** power) ** (1 / power) / 2)
  return { box, points, profile: { left: reach.map((d) => 0.5 - d), right: reach.map((d) => 0.5 + d) }, region: { on, w: gw, h: gh } }
}

function shrink({ data, w: sw, h: sh }: Mask, w: number, h: number) {
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const ya = Math.floor((y * sh) / h)
    const yb = Math.max(ya + 1, Math.floor(((y + 1) * sh) / h))
    for (let x = 0; x < w; x++) {
      const xa = Math.floor((x * sw) / w)
      const xb = Math.max(xa + 1, Math.floor(((x + 1) * sw) / w))
      let sum = 0
      for (let j = ya; j < yb; j++) for (let i = xa; i < xb; i++) sum += data[j * sw + i]
      out[y * w + x] = sum / ((yb - ya) * (xb - xa))
    }
  }
  return out
}

function flood(grid: Float32Array, w: number, h: number, seed: Point): Uint8Array | null {
  const sx = clamp(Math.floor(seed.x * w), 0, w - 1)
  const sy = clamp(Math.floor(seed.y * h), 0, h - 1)
  // The gaze can rest on a gap, such as inside a handle, so take the nearest solid cell.
  let start = -1
  let nearest = 0.08 * Math.max(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y * w + x] < 0.5) continue
      const d = Math.hypot(x - sx, y - sy)
      if (d < nearest) [nearest, start] = [d, y * w + x]
    }
  }
  if (start < 0) return null
  const on = new Uint8Array(w * h)
  const queue = [start]
  on[start] = 1
  while (queue.length) {
    const i = queue.pop()!
    const x = i % w
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= on.length || on[j] || grid[j] < 0.5) continue
      on[j] = 1
      queue.push(j)
    }
  }
  return on
}

function profileOf(on: Uint8Array, w: number, x0: number, y0: number, x1: number, y1: number) {
  const left: number[] = []
  const right: number[] = []
  const rows = y1 - y0 + 1
  const cols = x1 - x0 + 1
  for (let r = 0; r < PROFILE_ROWS; r++) {
    const from = y0 + Math.floor((r * rows) / PROFILE_ROWS)
    const to = Math.max(from + 1, y0 + Math.floor(((r + 1) * rows) / PROFILE_ROWS))
    let [l, rgt] = [cols, 0]
    for (let y = from; y < to; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!on[y * w + x]) continue
        l = Math.min(l, x - x0)
        rgt = Math.max(rgt, x - x0 + 1)
      }
    }
    left.push(l / cols)
    right.push(rgt / cols)
  }
  return { left, right }
}

/** Evens out the staircase left by the pixel grid. */
function soften(points: Point[]) {
  const step = Math.max(1, Math.floor(points.length / 260))
  const kept = points.filter((_, i) => i % step === 0)
  const n = kept.length
  return kept.map((_, i) => {
    let [x, y, total] = [0, 0, 0]
    for (let d = -2; d <= 2; d++) {
      const weight = 3 - Math.abs(d)
      const p = kept[(i + d + n) % n]
      x += p.x * weight; y += p.y * weight; total += weight
    }
    return { x: x / total, y: y / total }
  })
}

export function pathFrom(points: Point[], box: Rect) {
  return 'M' + points.map((p) => `${(box.x + p.x * box.w).toFixed(1)} ${(box.y + p.y * box.h).toFixed(1)}`).join('L') + 'Z'
}

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))

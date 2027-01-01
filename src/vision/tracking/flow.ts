import type { Point, Rect } from '../../world/mapping.ts'

/** One small grey picture. Positions in this folder are in its pixels unless they say otherwise. */
export interface Grey { data: Float32Array; w: number; h: number }
/** The same picture at full, half and quarter size, so that large steps can be found on the small ones. */
export type Pyramid = Grey[]

const LEVELS = 3
/** Half the side of the patch that is compared. */
const REACH = 4
const STEPS = 7
/** A point that does not come back to within this distance was not really followed. */
const RETURNS = 1.2

export function greyOf(rgba: ArrayLike<number>, w: number, h: number): Grey {
  const data = new Float32Array(w * h)
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]
  return { data, w, h }
}

export function pyramidOf(grey: Grey): Pyramid {
  const out = [grey]
  while (out.length < LEVELS) out.push(halved(out[out.length - 1]))
  return out
}

function halved({ data, w: sw, h: sh }: Grey): Grey {
  const [w, h] = [sw >> 1, sh >> 1]
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * 2 * sw + x * 2
      out[y * w + x] = (data[i] + data[i + 1] + data[i + sw] + data[i + sw + 1]) / 4
    }
  }
  return { data: out, w, h }
}

const SIDE = 2 * REACH + 1
const patch = new Float32Array(SIDE * SIDE)
const slopeX = new Float32Array(SIDE * SIDE)
const slopeY = new Float32Array(SIDE * SIDE)

/** Between four pixels. The caller keeps the position inside. */
function sample({ data, w }: Grey, x: number, y: number) {
  const [x0, y0] = [x | 0, y | 0]
  const [fx, fy] = [x - x0, y - y0]
  const i = y0 * w + x0
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + w] * (1 - fx) + data[i + w + 1] * fx) * fy
}

const fits = ({ w, h }: Grey, x: number, y: number) => x > REACH + 1 && y > REACH + 1 && x < w - REACH - 3 && y < h - REACH - 3

/** Lucas and Kanade's method: where the patch around a point went. Null when it cannot be told. */
function step(from: Pyramid, to: Pyramid, at: Point, guess: Point): Point | null {
  let [gx, gy] = [guess.x / 2 ** LEVELS, guess.y / 2 ** LEVELS]
  let solved = false
  for (let level = LEVELS - 1; level >= 0; level--) {
    const [a, b] = [from[level], to[level]]
    const k = 1 / 2 ** level
    const [px, py] = [at.x * k, at.y * k]
    gx *= 2
    gy *= 2
    if (!fits(a, px, py)) continue
    let [xx, xy, yy] = [0, 0, 0]
    for (let j = 0, i = 0; j < SIDE; j++) {
      for (let c = 0; c < SIDE; c++, i++) {
        const [x, y] = [px + c - REACH, py + j - REACH]
        const dx = (sample(a, x + 1, y) - sample(a, x - 1, y)) / 2
        const dy = (sample(a, x, y + 1) - sample(a, x, y - 1)) / 2
        patch[i] = sample(a, x, y)
        slopeX[i] = dx
        slopeY[i] = dy
        xx += dx * dx; xy += dx * dy; yy += dy * dy
      }
    }
    const det = xx * yy - xy * xy
    // Without detail in both directions, any answer would be a guess.
    if (det < 1e4) continue
    for (let n = 0; n < STEPS; n++) {
      if (!fits(b, px + gx, py + gy)) return null
      let [ex, ey] = [0, 0]
      for (let j = 0, i = 0; j < SIDE; j++) {
        for (let c = 0; c < SIDE; c++, i++) {
          const miss = patch[i] - sample(b, px + gx + c - REACH, py + gy + j - REACH)
          ex += miss * slopeX[i]
          ey += miss * slopeY[i]
        }
      }
      const [mx, my] = [(yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det]
      gx += mx
      gy += my
      if (mx * mx + my * my < 0.0009) break
    }
    solved = level === 0
  }
  return solved ? { x: at.x + gx, y: at.y + gy } : null
}

export interface Match { from: Point; to: Point }

/** Follows points from one frame to the next, and keeps those that also lead back to where they started. */
export function followPoints(from: Pyramid, to: Pyramid, points: Point[], guess: Point = { x: 0, y: 0 }): Match[] {
  return points.flatMap((p) => {
    const there = step(from, to, p, guess)
    const back = there && step(to, from, there, { x: p.x - there.x, y: p.y - there.y })
    return back && Math.hypot(back.x - p.x, back.y - p.y) < RETURNS ? [{ from: p, to: there }] : []
  })
}

/** Points worth following: the spot with the most detail in each cell of a grid over the box. */
export function pointsIn(grey: Grey, box: Rect, columns: number, rows: number, avoid: Rect[] = []): Point[] {
  const out: Point[] = []
  const { data, w, h } = grey
  const [cw, ch] = [box.w / columns, box.h / rows]
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      let best = 40
      let at: Point | null = null
      const [x0, y0] = [box.x + c * cw, box.y + r * ch]
      const stride = Math.max(1, Math.round(Math.min(cw, ch) / 5))
      for (let y = Math.max(REACH + 3, Math.round(y0)); y < Math.min(h - REACH - 3, y0 + ch); y += stride) {
        for (let x = Math.max(REACH + 3, Math.round(x0)); x < Math.min(w - REACH - 3, x0 + cw); x += stride) {
          const i = y * w + x
          const [dx, dy] = [data[i + 1] - data[i - 1], data[i + w] - data[i - w]]
          const [ax, ay] = [data[i + w + 1] - data[i - w - 1], data[i + w - 1] - data[i - w + 1]]
          // Large only where the brightness changes along both diagonals or both axes: a corner, not a line.
          const detail = Math.min(Math.abs(dx), Math.abs(dy)) * 4 + Math.min(Math.abs(ax), Math.abs(ay)) * 4
          if (detail > best && !avoid.some((a) => inside(a, x, y))) [best, at] = [detail, { x, y }]
        }
      }
      if (at) out.push(at)
    }
  }
  return out
}

const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h

export const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b)
  return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : 0
}

export interface Shift { dx: number; dy: number; /** How much larger it became. */ scale: number; /** How many points agree, 0 to 1. */ share: number }

/** The movement most points agree on. A few that stuck to something else change nothing. */
export function shiftOf(matches: Match[], asked: number): Shift | null {
  if (matches.length < 3) return null
  const dx = median(matches.map((m) => m.to.x - m.from.x))
  const dy = median(matches.map((m) => m.to.y - m.from.y))
  const ratios: number[] = []
  for (let i = 0; i < matches.length; i++) {
    for (let j = i + 1; j < matches.length; j++) {
      const before = Math.hypot(matches[i].from.x - matches[j].from.x, matches[i].from.y - matches[j].from.y)
      if (before > 6) ratios.push(Math.hypot(matches[i].to.x - matches[j].to.x, matches[i].to.y - matches[j].to.y) / before)
    }
  }
  const far = Math.max(1.5, Math.hypot(dx, dy) * 0.35)
  const agree = matches.filter((m) => Math.hypot(m.to.x - m.from.x - dx, m.to.y - m.from.y - dy) < far).length
  return { dx, dy, scale: ratios.length > 2 ? Math.min(1.15, Math.max(0.87, median(ratios))) : 1, share: agree / Math.max(asked, 1) }
}

/** How the camera itself moved, read from everything that is not an object. */
export function cameraShift(from: Pyramid, to: Pyramid, objects: Rect[]): Shift | null {
  const { w, h } = from[0]
  const points = pointsIn(from[0], { x: 0, y: 0, w, h }, 8, 5, objects)
  const shift = shiftOf(followPoints(from, to, points), points.length)
  return shift && shift.share > 0.3 ? shift : null
}

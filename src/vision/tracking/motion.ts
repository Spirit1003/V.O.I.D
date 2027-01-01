import type { Rect } from '../../world/mapping.ts'
import { type Grey, median, type Shift } from './flow.ts'

/** Side of a cell, in pixels of the picture given. */
const CELL = 4
/** A change smaller than this is noise, in steps of grey. */
const LEAST = 9
/** When this much of the picture changed, it was the light or the scene, and not an object. */
const MOST = 0.35

export interface Older { grey: Grey; /** How the camera moved since then, in pixels of this picture. */ since: Pick<Shift, 'dx' | 'dy'> }

/**
 * Where something moves, whatever it is. A place counts only when it differs from two earlier moments:
 * the spot an object has just left differs from one of them alone. Says nothing about what moves.
 */
export function movingThings(now: Grey, [first, second]: [Older, Older]): Rect[] {
  const { w, h } = now
  const [cols, rows] = [Math.floor(w / CELL), Math.floor(h / CELL)]
  const change = new Float32Array(cols * rows)
  const differ = (older: Older, x: number, y: number) => {
    const [ox, oy] = [Math.round(x - older.since.dx), Math.round(y - older.since.dy)]
    return ox < 0 || oy < 0 || ox >= w || oy >= h ? 0 : Math.abs(now.data[y * w + x] - older.grey.data[oy * w + ox])
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) sum += Math.min(differ(first, c * CELL + x, r * CELL + y), differ(second, c * CELL + x, r * CELL + y))
      change[r * cols + c] = sum / (CELL * CELL)
    }
  }
  const usual = median([...change])
  const limit = Math.max(LEAST, usual * 4)
  const on = change.map((v) => (v > limit ? 1 : 0))
  const count = on.reduce((a, b) => a + b, 0)
  if (!count || count > on.length * MOST) return []

  const out: Rect[] = []
  for (let start = 0; start < on.length; start++) {
    if (!on[start]) continue
    let [x0, y0, x1, y1, cells] = [cols, rows, 0, 0, 0]
    const queue = [start]
    on[start] = 0
    while (queue.length) {
      const i = queue.pop()!
      const [x, y] = [i % cols, Math.floor(i / cols)]
      cells++
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      // Reaches over one empty cell, because the plain middle of an object changes less than its edges.
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [x + dx, y + dy]
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !on[ny * cols + nx]) continue
          on[ny * cols + nx] = 0
          queue.push(ny * cols + nx)
        }
      }
    }
    if (cells >= 3) out.push({ x: x0 * CELL, y: y0 * CELL, w: (x1 - x0 + 1) * CELL, h: (y1 - y0 + 1) * CELL })
  }
  return out
}

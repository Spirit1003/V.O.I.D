import type { Rect } from '../../world/mapping.ts'

/** The colours of something, as shares of 64 mixtures. Enough to tell two things apart when they cross. */
export type Colours = Float32Array

/** Read from an ellipse inside the box, because the corners belong to the background. */
export function coloursIn(rgba: ArrayLike<number>, w: number, h: number, box: Rect): Colours {
  const out = new Float32Array(64)
  const [cx, cy, rx, ry] = [box.x + box.w / 2, box.y + box.h / 2, Math.max(1, box.w * 0.42), Math.max(1, box.h * 0.42)]
  let sum = 0
  const stride = Math.max(1, Math.round(Math.sqrt((rx * ry) / 300)))
  for (let y = Math.max(0, Math.ceil(cy - ry)); y < Math.min(h, cy + ry); y += stride) {
    for (let x = Math.max(0, Math.ceil(cx - rx)); x < Math.min(w, cx + rx); x += stride) {
      const far = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
      if (far > 1) continue
      const i = (y * w + x) * 4
      const weight = 1 - far * 0.7
      out[(rgba[i] >> 6) * 16 + (rgba[i + 1] >> 6) * 4 + (rgba[i + 2] >> 6)] += weight
      sum += weight
    }
  }
  if (sum) for (let i = 0; i < 64; i++) out[i] /= sum
  return out
}

/** 1 for the same colours in the same amounts, 0 for nothing in common. */
export function alike(a: Colours, b: Colours) {
  let sum = 0
  for (let i = 0; i < 64; i++) sum += Math.sqrt(a[i] * b[i])
  return sum
}

export function blend(into: Colours, next: Colours, share: number) {
  for (let i = 0; i < 64; i++) into[i] = into[i] * (1 - share) + next[i] * share
}

/** Below this, edges are too soft for fine details to be trusted. Set from the demo photographs, sharp and blurred. */
export const SOFT = 0.02
/** Fewer real pixels than this across the object leaves nothing to compare. */
const SMALL = 170

/**
 * How much of the picture's contrast sits in fine detail. Dividing by the overall
 * contrast keeps a dim or plain object from being mistaken for a blurred one.
 */
export function sharpness(pixels: ArrayLike<number>, w: number, h: number): number {
  const grey = new Float32Array(w * h)
  let [sum, squares, n] = [0, 0, 0]
  for (let i = 0; i < grey.length; i++) {
    if (pixels[i * 4 + 3] < 200) { grey[i] = NaN; continue }
    const v = 0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]
    grey[i] = v
    sum += v; squares += v * v; n++
  }
  if (n < 50) return 0
  const contrast = squares / n - (sum / n) ** 2
  let [detail, m] = [0, 0]
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const l = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w]
      // Not a number beside the cut edge, which would count as a very sharp one.
      if (l !== l) continue
      detail += l * l; m++
    }
  }
  return m ? detail / m / Math.max(60, contrast) : 0
}

/** Judges the object alone, always at the same size, so the threshold means the same thing everywhere. */
export function isPoor(cutout: HTMLCanvasElement): boolean {
  return Math.max(cutout.width, cutout.height) < SMALL || sharpnessOf(cutout) < SOFT
}

export function sharpnessOf(cutout: HTMLCanvasElement): number {
  const k = 320 / Math.max(cutout.width, cutout.height)
  const c = document.createElement('canvas')
  c.width = Math.max(8, Math.round(cutout.width * k))
  c.height = Math.max(8, Math.round(cutout.height * k))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(cutout, 0, 0, c.width, c.height)
  return sharpness(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
}

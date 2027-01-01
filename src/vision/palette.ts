import type { Fact } from '../../shared/types.ts'
import { canvasOf } from './pixels.ts'

export interface Colour { hex: string; share: number }

/** The few colours that make up an object, largest first. Plain k-means on a small copy. */
export function coloursOf(pixels: ArrayLike<number>, wanted = 5): Colour[] {
  const points: number[][] = []
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 200) points.push([pixels[i], pixels[i + 1], pixels[i + 2]])
  if (points.length < 20) return []
  const apart = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.25
  // Each start is the point furthest from the others, so a small bright detail is not lost.
  let centres = [points[points.length >> 1]]
  while (centres.length < wanted) {
    let [far, most] = [points[0], -1]
    for (const p of points) {
      const d = Math.min(...centres.map((c) => apart(p, c)))
      if (d > most) [far, most] = [p, d]
    }
    centres.push(far)
  }
  let groups: number[][][] = []
  for (let round = 0; round < 8; round++) {
    groups = centres.map(() => [])
    for (const p of points) groups[centres.reduce((best, c, i) => (apart(p, c) < apart(p, centres[best]) ? i : best), 0)].push(p)
    centres = centres.map((c, i) => groups[i].length ? [0, 1, 2].map((k) => groups[i].reduce((s, p) => s + p[k], 0) / groups[i].length) : c)
  }
  const found = centres.map((c, i) => ({ c, n: groups[i].length })).sort((a, b) => b.n - a.n)
  const kept: typeof found = []
  for (const f of found) {
    const twin = kept.find((k) => apart(k.c, f.c) < 260)
    if (twin) twin.n += f.n
    else if (f.n / points.length > 0.015) kept.push({ ...f })
  }
  const total = kept.reduce((s, k) => s + k.n, 0)
  return kept.sort((a, b) => b.n - a.n).map(({ c, n }) => ({ hex: '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), share: n / total }))
}

const lab = (hex: string) => {
  const f = (at: number) => { const c = parseInt(hex.slice(at, at + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const [r, g, b] = [f(1), f(3), f(5)]
  const [l, m, s] = [Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b), Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b)]
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]
}

/** How differently two things are coloured, 0 to about 1. Brightness counts half, because shade changes it most. */
export function paletteGap(a: Colour[], b: Colour[]): number {
  const apart = (p: number[], q: number[]) => Math.hypot((p[0] - q[0]) / 2, (p[1] - q[1]) * 2, (p[2] - q[2]) * 2)
  const oneWay = (from: Colour[], to: Colour[]) => from.reduce((sum, c) => sum + c.share * Math.min(...to.map((t) => apart(lab(c.hex), lab(t.hex)))), 0)
  return Math.max(oneWay(a, b), oneWay(b, a))
}

export function coloursIn(cutout: HTMLCanvasElement): Colour[] {
  return coloursOf(canvasOf(cutout, 56, 56).getImageData(0, 0, 56, 56).data)
}

/** Measured on the spot, so it needs no source and no estimate. */
export function paletteFact(cutout: HTMLCanvasElement, relit = false): Fact | null {
  const colours = coloursIn(cutout)
  if (colours.length < 2) return null
  return {
    topic: 'palette', label: 'Its colours', value: { shape: 'palette', colours }, confidence: 1,
    detail: relit ? 'Corrected for the light.' : 'As the camera sees them.', source: { name: 'Measured from the picture' },
  }
}

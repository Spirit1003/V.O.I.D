import { canvasOf } from './pixels.ts'

/** What has to be multiplied to undo the light, per channel, in linear light. */
export type Gains = [number, number, number]

const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const encoded = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/**
 * Reads the light from the whole picture, because an object alone cannot tell: a grey cup in warm
 * light and a beige cup in white light look the same. The brightest things that could be white,
 * such as paper, a wall or a reflection, show its colour. Lamps and daylight run from orange to blue,
 * so a bright green or pink thing is never taken for white. Without a candidate, colour is left alone.
 */
export function readLight(pixels: ArrayLike<number>): Gains {
  const seen: { y: number; r: number; b: number }[] = []
  const all: number[] = []
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue
    const [r, g, b] = [linear(pixels[i]), linear(pixels[i + 1]), linear(pixels[i + 2])]
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    all.push(y)
    // A burnt out pixel has lost its colour, and a black one never had any.
    if (Math.max(r, g, b) > 0.97 || y < 0.01) continue
    const [u, v] = [Math.log(r / Math.max(g, 1e-4)), Math.log(b / Math.max(g, 1e-4))]
    if (Math.abs(v + 1.35 * u) < 0.28 && Math.abs(u) < 0.75) seen.push({ y, r: u, b: v })
  }
  if (!all.length) return [1, 1, 1]
  all.sort((a, b) => a - b)
  const top = all[Math.floor(all.length * 0.98)]
  const bright = seen.filter((p) => p.y > top * 0.55)
  // Wood and skin are orange too, so a strong tint is only half believed.
  const trust = bright.length / all.length > 0.004 ? 1 : 0
  const [u, v] = trust ? [middle(bright.map((p) => p.r)), middle(bright.map((p) => p.b))] : [0, 0]
  const belief = 1 / (1 + Math.max(0, Math.hypot(u, v) - 0.45) * 1.2)
  const [r, b] = [Math.exp(-u * belief), Math.exp(-v * belief)]
  // Something in almost every scene is close to white. Darker than that means too little light.
  const lift = clamp(0.82 / Math.max(top, 0.02), 1, 6)
  const even = 1 / (0.2126 * r + 0.7152 + 0.0722 * b)
  return [r * lift * even, lift * even, b * lift * even]
}

/** Applies the gains, bending the brightest values over instead of cutting them off. */
export function relight(pixels: Uint8ClampedArray, gains: Gains) {
  const tables = gains.map((gain) => Uint8ClampedArray.from({ length: 256 }, (_, i) => {
    const v = linear(i) * gain
    return Math.round(encoded(v < 0.75 ? v : 0.75 + 0.25 * (1 - Math.exp(-(v - 0.75) / 0.25))))
  }))
  for (let i = 0; i < pixels.length; i += 4) for (let c = 0; c < 3; c++) pixels[i + c] = tables[c][pixels[i + c]]
}

export const isPlain = (gains: Gains) => gains.every((g) => Math.abs(g - 1) < 0.06)

/** Reads the light of a scene from a small copy of it. */
export function lightIn(scene: HTMLCanvasElement): Gains {
  const [w, h] = [128, Math.max(8, Math.round((128 * scene.height) / scene.width))]
  return readLight(canvasOf(scene, w, h).getImageData(0, 0, w, h).data)
}

/** Even black cloth and rubber send back about this much of the light that falls on them. */
const BLACKEST = 0.05

/** The light on one object, which can stand in the shade of a bright room. */
export function lightOn(scene: HTMLCanvasElement, object: HTMLCanvasElement): Gains {
  const gains = lightIn(scene)
  const { data } = canvasOf(object, 48, 48).getImageData(0, 0, 48, 48)
  const own: number[] = []
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) own.push(0.2126 * linear(data[i]) * gains[0] + 0.7152 * linear(data[i + 1]) * gains[1] + 0.0722 * linear(data[i + 2]) * gains[2])
  if (own.length < 20) return gains
  const brightest = own.sort((a, b) => a - b)[Math.floor(own.length * 0.95)]
  const more = clamp(BLACKEST / Math.max(brightest, 0.002), 1, 4)
  return gains.map((g) => g * more) as Gains
}

/** The same picture as it would look in plain daylight. */
export function inDaylight(picture: HTMLCanvasElement, gains: Gains): HTMLCanvasElement {
  if (isPlain(gains)) return picture
  const g = canvasOf(picture, picture.width, picture.height)
  const image = g.getImageData(0, 0, picture.width, picture.height)
  relight(image.data, gains)
  g.putImageData(image, 0, 0)
  return g.canvas
}

/**
 * One readable colour taken from the object itself. Lightness is fixed so it always
 * works on the darkened scene. Grey objects stay close to grey.
 */
export function accentOf(cutout: HTMLCanvasElement): string {
  const n = 48
  const small = document.createElement('canvas')
  small.width = small.height = n
  const g = small.getContext('2d', { willReadFrequently: true })!
  g.drawImage(cutout, 0, 0, n, n)
  return accentFrom(g.getImageData(0, 0, n, n).data)
}

export function accentFrom(pixels: ArrayLike<number>): string {
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, a: 0, b: 0 }))
  let solid = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue
    solid++
    const [l, a, b] = oklab(pixels[i], pixels[i + 1], pixels[i + 2])
    const chroma = Math.hypot(a, b)
    if (chroma < 0.025 || l < 0.15) continue
    const bin = bins[Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * bins.length)]
    bin.weight += chroma
    bin.a += a * chroma
    bin.b += b * chroma
  }
  // Neighbouring bins count together, so a hue that straddles two is not split.
  const n = bins.length
  const joined = bins.map((bin, i) => {
    const near = [bins[(i + n - 1) % n], bin, bins[(i + 1) % n]]
    return { weight: near.reduce((s, x) => s + x.weight, 0), a: near.reduce((s, x) => s + x.a, 0), b: near.reduce((s, x) => s + x.b, 0) }
  })
  const top = joined.reduce((p, q) => (q.weight > p.weight ? q : p))
  if (!solid || top.weight / solid < 0.008) return 'oklch(0.9 0.012 85)'
  const [a, b] = [top.a / top.weight, top.b / top.weight]
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  return `oklch(0.83 ${Math.min(0.15, Math.max(0.05, Math.hypot(a, b) * 1.25)).toFixed(3)} ${hue.toFixed(0)})`
}

function oklab(r: number, g: number, b: number): [number, number, number] {
  const f = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const [R, G, B] = [f(r), f(g), f(b)]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

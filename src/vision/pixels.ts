/** A copy of a picture at some size, ready to have its pixels read. */
export function canvasOf(picture: CanvasImageSource, w: number, h: number): CanvasRenderingContext2D {
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const g = out.getContext('2d', { willReadFrequently: true })!
  g.drawImage(picture, 0, 0, w, h)
  return g
}

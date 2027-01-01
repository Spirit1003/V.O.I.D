export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
export interface Rect extends Point, Size {}

/** Where a frame lands on screen when it fills the view and keeps its proportions. */
export function coverRect(frame: Size, view: Size): Rect {
  const scale = Math.max(view.w / frame.w, view.h / frame.h)
  const w = frame.w * scale
  const h = frame.h * scale
  return { x: (view.w - w) / 2, y: (view.h - h) / 2, w, h }
}

/** Where a frame lands when all of it has to be seen, as with an imported photo of any shape. */
export function containRect(frame: Size, view: Size): Rect {
  const scale = Math.min(view.w / frame.w, view.h / frame.h)
  const [w, h] = [frame.w * scale, frame.h * scale]
  return { x: (view.w - w) / 2, y: (view.h - h) / 2, w, h }
}

/** How much closer the viewer went, and how far the middle was pulled aside, in pixels. */
export interface Zoom extends Point { k: number }
export const NO_ZOOM: Zoom = { k: 1, x: 0, y: 0 }
const CLOSEST = 8

/** The picture can be pulled only as far as there is more of it beyond the edge. */
function kept({ k, x, y }: Zoom, base: Rect, view: Size): Zoom {
  const [mx, my] = [Math.max(0, (base.w * k - view.w) / 2), Math.max(0, (base.h * k - view.h) / 2)]
  return { k, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) }
}
export const zoomedRect = (base: Rect, { k, x, y }: Zoom): Rect => {
  const [w, h] = [base.w * k, base.h * k]
  return { x: base.x + (base.w - w) / 2 + x, y: base.y + (base.h - h) / 2 + y, w, h }
}
/** Goes closer to one point, which stays where it is on screen. */
export function zoomAt(zoom: Zoom, factor: number, at: Point, base: Rect, view: Size): Zoom {
  const k = Math.min(CLOSEST, Math.max(1, zoom.k * factor))
  const by = k / zoom.k
  const [cx, cy] = [base.x + base.w / 2, base.y + base.h / 2]
  return kept({ k, x: at.x - cx - (at.x - cx - zoom.x) * by, y: at.y - cy - (at.y - cy - zoom.y) * by }, base, view)
}
export const pull = (zoom: Zoom, dx: number, dy: number, base: Rect, view: Size) => kept({ ...zoom, x: zoom.x + dx, y: zoom.y + dy }, base, view)

/** Screen position to normalised frame position. A mirrored picture is flipped back. */
export function toFrame(p: Point, cover: Rect, mirrored = false): Point {
  const x = (p.x - cover.x) / cover.w
  return { x: mirrored ? 1 - x : x, y: (p.y - cover.y) / cover.h }
}

/** Normalised frame box to screen box. */
export function toScreen(box: Rect, cover: Rect, mirrored = false): Rect {
  const x = mirrored ? 1 - box.x - box.w : box.x
  return { x: cover.x + x * cover.w, y: cover.y + box.y * cover.h, w: box.w * cover.w, h: box.h * cover.h }
}

/** The box after its surroundings are scaled about a point. */
export function scaleAbout(box: Rect, origin: Point, k: number): Rect {
  return { x: origin.x + (box.x - origin.x) * k, y: origin.y + (box.y - origin.y) * k, w: box.w * k, h: box.h * k }
}

export const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

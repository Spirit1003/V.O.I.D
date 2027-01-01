import type { Point, Rect, Size } from '../world/mapping.ts'
import { accentOf } from './accent.ts'
import { inDaylight, isPlain, lightOn } from './light.ts'
import { DOUBTFUL, doubtOf, fallbackOutline, frameOutline, type FrameShape, type Mask, type Outline, traceOutline, wholeOutline } from './outline.ts'
import { isPoor } from './quality.ts'
import { canSegment, segment, segmentNear } from './segmenter.ts'

/** One thing lifted out of a frame. */
export interface Subject {
  id: number
  /** The object alone, on transparency, cropped to its box. */
  cutout: HTMLCanvasElement
  outline: Outline
  /** False when the outline is a plain region instead of the real edge. */
  exact: boolean
  /** The edge found is probably not the edge of anything, so a frame would serve better. */
  doubtful: boolean
  /** Set when the viewer placed a frame instead of asking for an edge. */
  framed?: FrameShape
  /** All of it is in the picture, so its outline is its real shape. */
  complete: boolean
  /** Its colours were corrected for the light it was seen in. */
  relit: boolean
  /** Too small or blurred for details to be trusted. */
  poor: boolean
  accent: string
  frame: Size
  still: HTMLCanvasElement
}

let count = 0

export function liftSubject(still: HTMLCanvasElement, at: Point): Subject {
  const found = findEdge(still, at)
  if (!found) return make(still, fallbackOutline(at, still.width / still.height), null, { doubtful: canSegment() })
  return make(still, found.outline, found.mask, { exact: true, doubtful: found.doubt > DOUBTFUL })
}

/** When the whole frame gives no trustworthy edge, looking closer often does: a handle, a leaf, a paw. */
function findEdge(still: HTMLCanvasElement, at: Point) {
  const judge = (mask: Mask | null) => {
    const outline = mask && traceOutline(mask, at)
    return outline ? { mask: mask!, outline, doubt: doubtOf(mask!, outline) } : null
  }
  const first = judge(segment(still, at))
  if (!canSegment() || (first && first.doubt <= DOUBTFUL)) return first
  const closer = [0.7, 0.45].map((share) => judge(segmentNear(still, at, share))).filter((x) => !!x).sort((a, b) => a.doubt - b.doubt)[0]
  // Has to be clearly good, because it saw less of the scene.
  return closer && closer.doubt <= DOUBTFUL * 0.7 ? closer : first
}

/** Exactly what the viewer framed. */
export const frameSubject = (still: HTMLCanvasElement, at: Point, shape: FrameShape, size: number): Subject =>
  make(still, frameOutline(shape, at, still.width / still.height, size), null, { framed: shape })

/** A picture from somewhere else: the object alone when its edge is clean, otherwise the picture as it is. */
export function pictureSubject(picture: HTMLCanvasElement, whole = false): Subject {
  const found = whole ? null : findEdge(picture, { x: 0.5, y: 0.5 })
  const { w, h } = found?.outline.box ?? { w: 0, h: 0 }
  // A small piece from the middle is a detail, not the thing the picture is about.
  if (found && found.doubt <= DOUBTFUL && w * h > 0.12) return make(picture, found.outline, found.mask, { exact: true }, false)
  return make(picture, wholeOutline(picture.width / picture.height), null, {}, false)
}

function make(still: HTMLCanvasElement, outline: Outline, mask: Mask | null, more: Partial<Subject> = {}, lit = true): Subject {
  const seen = cut(still, outline, mask)
  const light = lit ? lightOn(still, seen) : null
  const relit = !!light && !isPlain(light)
  const cutout = relit ? inDaylight(seen, light) : seen
  const { x, y, w, h } = outline.box
  const inside = x > 0.008 && y > 0.008 && x + w < 0.992 && y + h < 0.992
  return {
    id: ++count, cutout, outline, exact: false, doubtful: false, relit, poor: isPoor(seen), accent: accentOf(cutout), frame: { w: still.width, h: still.height }, still, ...more,
    complete: !!mask && inside && !more.doubtful,
  }
}

/** For a name with no picture. Keeps its place in the scene without pretending to be a photo. */
export function blankSubject(): Subject {
  const still = document.createElement('canvas')
  still.width = still.height = 8
  const outline: Outline = { ...fallbackOutline({ x: 0.5, y: 0.5 }, 1), box: { x: 0, y: 0, w: 1, h: 1 } }
  return { id: ++count, cutout: still, outline, exact: false, doubtful: false, complete: false, relit: false, poor: false, accent: accentOf(still), frame: { w: 8, h: 8 }, still }
}

function cut(still: HTMLCanvasElement, { box, points, region }: Outline, mask: Mask | null) {
  const out = document.createElement('canvas')
  const px = { x: box.x * still.width, y: box.y * still.height, w: box.w * still.width, h: box.h * still.height }
  out.width = Math.max(1, Math.round(px.w))
  out.height = Math.max(1, Math.round(px.h))
  const g = out.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  if (!mask) {
    g.beginPath()
    points.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x * out.width, p.y * out.height))
    g.clip()
    g.drawImage(still, px.x, px.y, px.w, px.h, 0, 0, out.width, out.height)
    return out
  }
  g.drawImage(still, px.x, px.y, px.w, px.h, 0, 0, out.width, out.height)

  const alpha = document.createElement('canvas')
  alpha.width = mask.w
  alpha.height = mask.h
  const a = alpha.getContext('2d')!
  const image = a.createImageData(mask.w, mask.h)
  for (let y = 0; y < mask.h; y++) {
    const ry = Math.min(region.h - 1, Math.floor((y * region.h) / mask.h))
    for (let x = 0; x < mask.w; x++) {
      const i = y * mask.w + x
      // Starting above one half trims the light fringe the background leaves on the edge.
      const v = Math.min(1, Math.max(0, (mask.data[i] - 0.55) / 0.35))
      if (v && near(region, Math.min(region.w - 1, Math.floor((x * region.w) / mask.w)), ry)) image.data[i * 4 + 3] = v * v * (3 - 2 * v) * 255
    }
  }
  a.putImageData(image, 0, 0)
  g.globalCompositeOperation = 'destination-in'
  g.drawImage(alpha, box.x * mask.w, box.y * mask.h, box.w * mask.w, box.h * mask.h, 0, 0, out.width, out.height)
  return out
}

function near({ on, w, h }: Outline['region'], x: number, y: number) {
  return on[y * w + x] || (x > 0 && on[y * w + x - 1]) || (x < w - 1 && on[y * w + x + 1]) || (y > 0 && on[(y - 1) * w + x]) || (y < h - 1 && on[(y + 1) * w + x])
}

const LONGEST = 640
/** A frame is often one part of something, so more of the surroundings goes along, and is easier to see. */
const FRAMED = { longest: 900, pad: 0.7, shade: 0.5 }

/**
 * What the vision model sees: the object at full brightness with a dim margin.
 * The margin gives it context, and the brightness says which thing is meant.
 */
export function cropForVision({ still, framed, outline: { box, points } }: Subject): { image: string; area: Rect } {
  const { longest, pad: margin, shade } = framed ? FRAMED : { longest: LONGEST, pad: 0.14, shade: 0.72 }
  const pad = margin * Math.max(box.w, box.h)
  const x = Math.max(0, box.x - pad)
  const y = Math.max(0, box.y - pad)
  const area: Rect = { x, y, w: Math.min(1, box.x + box.w + pad) - x, h: Math.min(1, box.y + box.h + pad) - y }
  const k = Math.min(1, longest / Math.max(area.w * still.width, area.h * still.height))
  const out = document.createElement('canvas')
  out.width = Math.round(area.w * still.width * k)
  out.height = Math.round(area.h * still.height * k)
  const g = out.getContext('2d')!
  const draw = () => g.drawImage(still, x * still.width, y * still.height, area.w * still.width, area.h * still.height, 0, 0, out.width, out.height)
  draw()
  g.fillStyle = `rgb(0 0 0 / ${shade})`
  g.fillRect(0, 0, out.width, out.height)
  g.beginPath()
  points.forEach((p, i) => {
    const px = ((box.x + p.x * box.w - x) / area.w) * out.width
    const py = ((box.y + p.y * box.h - y) / area.h) * out.height
    g[i ? 'lineTo' : 'moveTo'](px, py)
  })
  g.clip()
  draw()
  return { image: out.toDataURL('image/jpeg', 0.82).split(',')[1], area }
}

/** A small copy of the object, for standing it among others. */
export function thumbnail({ cutout }: Subject, longest = 260): string {
  const k = Math.min(1, longest / Math.max(cutout.width, cutout.height))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(cutout.width * k))
  out.height = Math.max(1, Math.round(cutout.height * k))
  out.getContext('2d')!.drawImage(cutout, 0, 0, out.width, out.height)
  return out.toDataURL('image/webp', 0.85)
}

/** A dark, soft version of the scene, drawn once so nothing has to blur every frame. */
export function fallenWorld(still: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = 256
  out.height = Math.max(1, Math.round((256 * still.height) / still.width))
  const g = out.getContext('2d')!
  g.filter = 'blur(9px) saturate(.7)'
  g.drawImage(still, -12, -12, out.width + 24, out.height + 24)
  g.filter = 'none'
  // Bright scenes are darkened further, so text stays readable over a white table or snow.
  const { data } = g.getImageData(0, 0, out.width, out.height)
  let peak = 1
  for (let i = 0; i < data.length; i += 16) peak = Math.max(peak, data[i], data[i + 1], data[i + 2])
  g.fillStyle = `rgb(9 10 13 / ${Math.min(0.86, Math.max(0.5, 1 - 40 / peak)).toFixed(2)})`
  g.fillRect(0, 0, out.width, out.height)
  return out
}

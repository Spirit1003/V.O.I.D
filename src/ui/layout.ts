import type { Scene, Tier } from '../intel/compose.ts'
import type { Rect, Size } from '../world/mapping.ts'

export type Side = 'left' | 'right'

export interface Block {
  id: string
  h: number
  /** Long prose reads badly with a ragged left edge, so it asks for the right side. */
  prefers?: Side
}

export interface Shape {
  /** Width over height. */
  aspect: number
  profile: { left: number[]; right: number[] }
}

export interface Placement { x: number; y: number; side: Side }

export interface Frame {
  object: Rect
  /** Vertical space for text columns. */
  top: number
  bottom: number
  /** Width a block may use on each side at the object's widest point. */
  room: Record<Side, number>
  narrow: boolean
}

export const MARGIN = 44
export const GAP = 36
const ROW_GAP = 26
const HEADER = 76
const FOOTER = 102
const DETAIL = 120
export const SHELF_LABELS = 74
export const SHELF_PEER = 112
/** The years and their captions, under the line. */
const YEARS = 112
/** The band of colours and its captions. */
const STUDIO = 78
const WIDTHS: Record<Tier | 'title', number> = { title: 440, lead: 340, support: 300 }

/** Sizes the object for its scene. `rank` is its place among peers, 0 to 1. */
export function frameFor(view: Size, scene: Scene, shape: Shape, rank = 0.5): Frame {
  if (view.w < 820) {
    const object = fit(shape.aspect, view.w - 72, view.h * 0.32)
    return {
      object: { ...object, x: (view.w - object.w) / 2, y: HEADER }, narrow: true,
      top: HEADER + object.h + 28, bottom: Infinity, room: { left: view.w - 40, right: view.w - 40 },
    }
  }
  const usable = view.h - HEADER - FOOTER
  const floor = view.h - FOOTER
  let [maxW, maxH, cx, base, bottom] = [view.w * 0.34, usable * 0.74, view.w / 2, 0, floor]
  if (scene === 'territory') {
    ;[maxW, maxH, base] = [view.w * 0.36, usable * 0.6, floor - usable * 0.12]
    bottom = floor - usable * 0.2
  } else if (scene === 'shelf') {
    ;[maxW, maxH, base] = [view.w * 0.24, usable * 0.6, floor - SHELF_LABELS]
    cx = view.w * (0.37 + 0.26 * rank)
    bottom = base - SHELF_PEER - 20
  } else if (scene === 'timeline') {
    ;[maxW, maxH, base] = [view.w * 0.3, usable * 0.64, floor - YEARS]
    bottom = base - 30
  } else if (scene === 'studio') {
    ;[maxW, maxH, base] = [view.w * 0.32, usable * 0.68, floor - STUDIO]
    bottom = base - 22
  } else if (scene === 'listen') {
    // Leaves room on the right for the record and its songs.
    ;[maxW, maxH, cx] = [view.w * 0.24, usable * 0.62, view.w * 0.43]
  } else if (scene === 'anatomy') {
    ;[maxW, maxH] = [view.w * 0.32, usable * 0.84]
  }
  const size = fit(shape.aspect, maxW, maxH)
  const y = base ? base - size.h : HEADER + (usable - size.h) / 2
  const object = { ...size, x: cx - size.w / 2, y }
  return {
    object, narrow: false, top: HEADER, bottom,
    room: { left: object.x - GAP - MARGIN, right: view.w - object.x - object.w - GAP - MARGIN },
  }
}

const fit = (aspect: number, maxW: number, maxH: number): Size => {
  const h = Math.min(maxH, maxW / aspect)
  return { w: h * aspect, h }
}

export const widthOf = (tier: Tier | 'title', frame: Frame, side?: Side) =>
  Math.round(frame.narrow ? frame.room.left : Math.min(WIDTHS[tier], side ? frame.room[side] : Math.min(frame.room.left, frame.room.right)))

/** The outer edge of the silhouette across a band of rows, on one side. */
export function edgeAt(frame: Frame, shape: Shape, y0: number, y1: number, side: Side): number {
  const { object } = frame
  const rows = shape.profile.left.length
  const cx = object.x + object.w / 2
  // Free of the object, text may come in, but the two sides never meet.
  let edge = side === 'left' ? cx - 12 : cx + 12
  for (let r = 0; r < rows; r++) {
    const y = object.y + ((r + 0.5) / rows) * object.h
    if (y < y0 - 28 || y > y1 + 28) continue
    edge = side === 'left'
      ? Math.min(edge, object.x + shape.profile.left[r] * object.w)
      : Math.max(edge, object.x + shape.profile.right[r] * object.w)
  }
  return edge
}

interface Request {
  frame: Frame
  shape: Shape
  /** In reading order: the title, then facts from most to least important. */
  blocks: Block[]
  widths: Record<string, number>
  /** Sides already used by the scene. */
  taken?: Side
  /** The fact being read. It may push others down but never moves itself. */
  open?: { id: string; extra: number }
}

export interface Layout {
  placed: Record<string, Placement>
  overflow: string[]
  /** Total height, for the scrolling layout. */
  height: number
  /** False when the open fact's detail would run into the object, so it needs a surface of its own. */
  clear: boolean
}

/**
 * Packs blocks beside the silhouette in order of importance. Each goes to the
 * side with more room left. One that fits nowhere is left out, and a shorter one may take the space.
 */
export function arrange({ frame, shape, blocks, widths, taken, open }: Request): Layout {
  const placed: Record<string, Placement> = {}
  if (frame.narrow) {
    let y = frame.top
    for (const b of blocks) {
      placed[b.id] = { x: 20, y, side: 'right' }
      y += b.h + (open?.id === b.id ? open.extra : 0) + ROW_GAP
    }
    return { placed, overflow: [], height: y + FOOTER, clear: true }
  }

  // Beside a tall object the text starts level with it, unless the window is too short to spare the room.
  const tall = frame.object.h > (frame.bottom - frame.top) * 0.7 && frame.bottom - frame.top > 520
  const start = Math.max(frame.top, tall ? Math.min(frame.object.y, frame.top + 60) : frame.top)
  const next: Record<Side, number> = { left: start, right: start }
  const columns: Record<Side, Block[]> = { left: [], right: [] }
  const sides: Side[] = taken ? [taken === 'left' ? 'right' : 'left'] : ['left', 'right']
  const overflow: string[] = []

  blocks.forEach((b, i) => {
    const order = [...sides].sort((p, q) => next[p] - next[q])
    if (i === 0) order.sort((p) => (p === 'left' ? -1 : 1))
    else if (b.prefers && sides.includes(b.prefers) && next[b.prefers] - next[order[0]] < 150) order.sort((p) => (p === b.prefers ? -1 : 1))
    const side = order.find((s) => next[s] + b.h <= frame.bottom)
    if (!side) return void overflow.push(b.id)
    columns[side].push(b)
    next[side] += b.h + ROW_GAP
  })

  const put = (id: string, y: number, h: number, w: number, side: Side): Placement => {
    const edge = edgeAt(frame, shape, y, y + h, side)
    const x = side === 'left' ? Math.max(MARGIN, edge - GAP - w) : edge + GAP
    return (placed[id] = { x: Math.round(x), y: Math.round(y), side })
  }
  let clear = true
  for (const side of sides) {
    let shift = 0
    let y = start
    for (const b of columns[side]) {
      const here = put(b.id, y + shift, b.h, widths[b.id], side)
      if (open?.id === b.id) {
        // Judged on a typical height, never the measured one: that depends on this very answer, and the two would chase each other.
        const end = y + b.h + DETAIL
        const edge = edgeAt(frame, shape, y + b.h, end - 28, side)
        clear = end <= frame.bottom && (side === 'left' ? here.x + widths[b.id] <= edge : here.x >= edge)
        // Detail on its own surface covers what is below instead of pushing it.
        if (clear) shift = open.extra
      }
      y += b.h + ROW_GAP
    }
  }

  return { placed, overflow, height: frame.bottom, clear }
}

/** Spreads labels down a column in order, as near to their targets as possible without touching. */
export function spread(targets: number[], heights: number[], top: number, bottom: number, gap = 14): number[] {
  const ys = targets.map((t, i) => t - heights[i] / 2)
  for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i ? ys[i - 1] + heights[i - 1] + gap : top)
  for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i === ys.length - 1 ? bottom - heights[i] : ys[i + 1] - heights[i] - gap)
  return ys.map((y) => Math.round(Math.max(top, y)))
}

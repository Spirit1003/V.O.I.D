import type { Point, Rect } from '../world/mapping.ts'

/** Milliseconds in which a drawn position covers most of the way to the real one. Hides trembling without lagging behind. */
const EASE = 45

/** What is drawn for the followed object. It glides from one result to the next. */
export class Glide {
  #box: Rect | null = null
  #edge: Point[] | null = null
  #id: number | null = null
  #at = 0

  clear() {
    this.#box = this.#edge = this.#id = null
  }

  to(id: number, box: Rect, edge: Point[] | null, now: number): { box: Rect; edge: Point[] } {
    const share = 1 - Math.exp(-Math.min(200, now - this.#at) / EASE)
    this.#at = now
    // Another object has nothing to glide from.
    if (id !== this.#id || !this.#box) {
      this.#id = id
      this.#box = { ...box }
      this.#edge = null
    }
    for (const side of ['x', 'y', 'w', 'h'] as const) this.#box[side] += (box[side] - this.#box[side]) * share
    const next = edge ?? ROUND
    this.#edge = this.#edge?.length === next.length ? this.#edge.map((p, i) => ({ x: p.x + (next[i].x - p.x) * share, y: p.y + (next[i].y - p.y) * share })) : next
    return { box: this.#box, edge: this.#edge }
  }
}

/** Used until an edge is traced: a soft shape that makes no claim about the real one. */
const ROUND: Point[] = Array.from({ length: 96 }, (_, i) => {
  const a = (i / 96) * Math.PI * 2
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** 0.62
  return { x: 0.5 + bend(Math.cos(a)) / 2, y: 0.5 + bend(Math.sin(a)) / 2 }
})

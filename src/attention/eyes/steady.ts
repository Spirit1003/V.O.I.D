import type { Point, Rect } from '../../world/mapping.ts'

/** One Euro filter: heavy smoothing while the gaze rests, almost none while it jumps. */
export class Steady {
  #at: Point | null = null
  #speed = { x: 0, y: 0 }
  #time = 0

  update(p: Point, now: number): Point {
    if (!this.#at || now - this.#time > 400) {
      this.#speed = { x: 0, y: 0 }
      this.#time = now
      return (this.#at = p)
    }
    const dt = Math.max(1, now - this.#time) / 1000
    this.#time = now
    const next = { ...this.#at }
    for (const axis of ['x', 'y'] as const) {
      const speed = (p[axis] - this.#at[axis]) / dt
      this.#speed[axis] += share(1, dt) * (speed - this.#speed[axis])
      next[axis] += share(0.7 + 0.0035 * Math.abs(this.#speed[axis]), dt) * (p[axis] - this.#at[axis])
    }
    return (this.#at = next)
  }

  reset() { this.#at = null }
}

const share = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))

export const LONG_BLINK = 800

/** Tells an ordinary blink, which must change nothing, from a long deliberate one, which means "go back". */
export class Blinks {
  threshold: number
  #since: number | null = null
  #raised = false

  constructor(threshold: number) { this.threshold = threshold }

  update(shut: number, now: number): 'open' | 'shut' | 'long' {
    if (shut < this.threshold) {
      this.#since = null
      this.#raised = false
      return 'open'
    }
    this.#since ??= now
    if (this.#raised || now - this.#since < LONG_BLINK) return 'shut'
    this.#raised = true
    return 'long'
  }
}

export interface Target { id: string; rect: Rect; control: boolean }

const gapTo = (p: Point, r: Rect) => Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.y - p.y, 0, p.y - r.y - r.h))
const middle = (p: Point, r: Rect) => Math.hypot(p.x - r.x - r.w / 2, p.y - r.y - r.h / 2)

/**
 * Picks what is most likely being looked at. Webcam gaze is often off by more than a line
 * of text, so the nearest target within reach wins, and the current one is kept until
 * another is clearly closer.
 */
export function snap(p: Point, targets: Target[], reach: number, view: { w: number; h: number }, current: string | null): Target | null {
  let best: Target | null = null
  let least = Infinity
  for (const t of targets) {
    const gap = gapTo(p, t.rect)
    if (gap > reach * (t.id === current ? 1.35 : 1)) continue
    // A target as big as a map would otherwise swallow everything drawn on top of it.
    const large = t.rect.w * t.rect.h > view.w * view.h * 0.2
    const cost = gap + (large ? reach * 0.8 : Math.min(reach, middle(p, t.rect)) * 0.25) - (t.id === current ? reach * 0.4 : 0)
    if (cost < least) [least, best] = [cost, t]
  }
  return best
}

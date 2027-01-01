import type { Rect } from '../world/mapping.ts'
import { alike, type Colours } from './tracking/look.ts'

/** One view of something at one moment, and how good it is. */
export interface Glimpse {
  /** Seconds into the film. For a camera, seconds since the look began. */
  seconds: number
  box: Rect
  /** 0 to 1: large, sharp, whole and surely the right thing. */
  clarity: number
  colours?: Colours
}

/** Another frame of the same thing, cut close, for the vision model. */
export interface Evidence { image: string; seconds: number | null }

/** Less different than this shows nothing new, and would only cost. */
const NEW = 0.16
/** A picture much worse than the best one misleads more than it helps. */
const GOOD_ENOUGH = 0.5

/** How much of another side of the thing one view shows compared with another, 0 to 1. */
export function difference(a: Glimpse, b: Glimpse) {
  const shape = Math.abs(Math.log((a.box.w / a.box.h) / (b.box.w / b.box.h)))
  const colour = a.colours && b.colours ? 1 - alike(a.colours, b.colours) : 0
  const time = Math.min(1, Math.abs(a.seconds - b.seconds) / 6)
  return Math.min(1, shape * 0.9 + colour * 1.4 + time * 0.14)
}

/** The clearest view first, then others that each show something the chosen ones do not. Often that is none. */
export function varied<T extends Glimpse>(views: T[], most: number): T[] {
  const best = views.reduce<T | null>((a, b) => (!a || b.clarity > a.clarity ? b : a), null)
  if (!best) return []
  const out = [best]
  while (out.length < most) {
    let [next, worth] = [null as T | null, 0]
    for (const v of views) {
      if (out.includes(v) || v.clarity < best.clarity * GOOD_ENOUGH) continue
      const fresh = Math.min(...out.map((o) => difference(o, v)))
      if (fresh >= NEW && fresh * v.clarity > worth) [next, worth] = [v, fresh * v.clarity]
    }
    if (!next) break
    out.push(next)
  }
  return out
}

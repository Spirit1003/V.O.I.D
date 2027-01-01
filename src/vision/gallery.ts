import type { Point, Rect } from '../world/mapping.ts'
import { cutOut } from '../media/film.ts'
import { difference, type Evidence, type Glimpse, varied } from './evidence.ts'
import { frameSubject, liftSubject, type Subject } from './subject.ts'
import { iou } from './tracking/tracker.ts'

interface Shot extends Glimpse { still: HTMLCanvasElement; heart: Point; film: number | null }

/** Each one is a whole frame, so only a few are kept. */
const MOST = 5

/** Frames taken while something is followed, so that the best of them can be used and not just the last. */
export class Gallery {
  #shots: Shot[] = []
  #began: number | null = null

  clear() {
    this.#shots = []
    this.#began = null
  }

  /** Takes a frame only when it is better than one that is kept, or shows something else. */
  offer(take: () => HTMLCanvasElement, box: Rect, heart: Point, clarity: number, film: number | null, now: number) {
    this.#began ??= now
    const next = { seconds: film ?? (now - this.#began) / 1000, box, clarity }
    if (this.#shots.length < MOST) return void this.#shots.push({ ...next, heart, film, still: take() })
    const twin = this.#shots.reduce((a, b) => (difference(b, next) < difference(a, next) ? b : a))
    const worst = this.#shots.reduce((a, b) => (b.clarity < a.clarity ? b : a))
    const gives = difference(twin, next) < 0.1 ? twin : worst
    if (gives.clarity < clarity) this.#shots[this.#shots.indexOf(gives)] = { ...next, heart, film, still: take() }
  }

  /** The object cut out of the clearest frame in which its edge can be found. The others go along as evidence. */
  best(): { subject: Subject; box: Rect; seconds: number | null; others: Evidence[] } | null {
    const ranked = [...this.#shots].sort((a, b) => b.clarity - a.clarity)
    if (!ranked.length) return null
    let chosen = ranked[0]
    let subject: Subject | null = null
    for (const shot of ranked.slice(0, 3)) {
      const lifted = liftSubject(shot.still, { x: shot.box.x + shot.heart.x * shot.box.w, y: shot.box.y + shot.heart.y * shot.box.h })
      // A different size means that something else was found there.
      if (lifted.doubtful || !lifted.exact || iou(lifted.outline.box, shot.box) < 0.35) continue
      ;[chosen, subject] = [shot, lifted]
      break
    }
    const { box, still } = chosen
    // Too blurred for an edge. A frame around it is honest about that.
    subject ??= frameSubject(still, { x: box.x + box.w / 2, y: box.y + box.h / 2 }, 'square', Math.min(0.95, Math.max(box.h, (box.w * still.width) / still.height) * 1.08))
    const rest = varied([{ ...chosen, clarity: Math.max(...ranked.map((s) => s.clarity)) }, ...ranked.filter((s) => s !== chosen)], 3).slice(1) as Shot[]
    return { subject, box, seconds: chosen.film, others: rest.map((s) => ({ image: cutOut(s.still, s.box, 512, 0.12, 0.82), seconds: s.film })) }
  }
}

import type { Look } from './session.ts'
import { iou } from './vision/tracking/tracker.ts'
import type { Rect } from './world/mapping.ts'

/** Which thing in which picture a look was at. */
export interface Where {
  source: string
  /** Its number while it is followed, which lasts until the source or the position in a film changes. */
  track: number | null
  /** Its line in a studied film, which lasts. */
  thread: number | null
  box: Rect
  /** Seconds into a film. */
  seconds: number | null
  /** The source moves, so a place in it says little about what is there. */
  moving: boolean
}

/** Each keeps a full frame, so this decides how much memory the past takes. */
const MOST = 12
/** The same place in a film, give or take a frame. */
const SAME_MOMENT = 0.35

/** What has been recognised in each source, so that looking at it again is instant and costs nothing. */
export class Memory {
  #kept: { where: Where; look: Look }[] = []
  #listeners = new Set<() => void>()
  #snapshot = this.#kept

  get = () => this.#snapshot
  subscribe = (run: () => void) => {
    this.#listeners.add(run)
    return () => { this.#listeners.delete(run) }
  }
  #changed() {
    this.#snapshot = [...this.#kept]
    this.#listeners.forEach((run) => run())
  }

  find = (where: Where) => this.#kept.find((k) => same(k.where, where)) ?? null

  keep(where: Where, look: Look) {
    this.#kept = [...this.#kept.filter((k) => !same(k.where, where)), { where, look }].slice(-MOST)
    this.#changed()
  }
  forget(where: Where) {
    this.#kept = this.#kept.filter((k) => !same(k.where, where))
    this.#changed()
  }
  /** Studying a film can find the line of something only after it was looked at. */
  link(source: string, threadOf: (where: Where) => number | null) {
    let some = false
    this.#kept = this.#kept.map((k) => {
      const thread = k.where.source === source && k.where.thread === null ? threadOf(k.where) : null
      if (thread === null) return k
      some = true
      return { ...k, where: { ...k.where, thread } }
    })
    if (some) this.#changed()
  }
  /** Everything from a source that is gone, or only what was tied to numbers that no longer mean anything. */
  drop(source: string, onlyTracks = false) {
    this.#kept = this.#kept.flatMap((k) => (k.where.source !== source ? [k] : onlyTracks ? [{ ...k, where: { ...k.where, track: null } }] : []))
    this.#changed()
  }
}

export function same(a: Where, b: Where) {
  if (a.source !== b.source) return false
  if (a.track !== null && a.track === b.track) return true
  if (a.thread !== null && b.thread !== null) return a.thread === b.thread
  if (a.moving && a.seconds === null) return false
  if (a.seconds !== null && (b.seconds === null || Math.abs(a.seconds - b.seconds) > SAME_MOMENT)) return false
  return iou(a.box, b.box) > 0.6
}

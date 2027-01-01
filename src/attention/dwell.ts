import type { Point } from '../world/mapping.ts'

/** Milliseconds from the moment the gaze settles. */
export interface Pace {
  notice: number
  prepare: number
  lock: number
  confirm: number
}

export const PACES = {
  quick: { notice: 250, prepare: 450, lock: 850, confirm: 1400 },
  natural: { notice: 450, prepare: 800, lock: 1500, confirm: 2400 },
  deliberate: { notice: 1000, prepare: 3000, lock: 4000, confirm: 5000 },
} satisfies Record<string, Pace>

export type PaceName = keyof typeof PACES
export type DwellPhase = 'idle' | 'notice' | 'prepare' | 'lock' | 'confirm'

export interface Dwell {
  phase: DwellPhase
  /** 0 when the gaze settles, 1 at confirmation. */
  progress: number
  anchor: Point | null
}

const IDLE: Dwell = { phase: 'idle', progress: 0, anchor: null }

/** Turns a stream of gaze positions into a selection. No timers and no DOM, so it can be replayed in tests. */
export class DwellDetector {
  pace: Pace
  radius: number
  #anchor: Point | null = null
  #since = 0
  #waitingToLeave: Point | null = null
  #last: Point | null = null

  constructor(pace: Pace, radius: number) {
    this.pace = pace
    this.radius = radius
  }

  update(point: Point | null, now: number): Dwell {
    this.#last = point
    if (!point) return this.#clear()
    if (this.#waitingToLeave) {
      if (distance(point, this.#waitingToLeave) < this.radius * 1.5) return IDLE
      this.#waitingToLeave = null
    }
    if (!this.#anchor || distance(point, this.#anchor) > this.radius) {
      this.#anchor = point
      this.#since = now
    }
    const held = now - this.#since
    const { notice, prepare, lock, confirm } = this.pace
    const phase = held >= confirm ? 'confirm' : held >= lock ? 'lock' : held >= prepare ? 'prepare' : held >= notice ? 'notice' : 'idle'
    return { phase, progress: Math.min(1, held / confirm), anchor: this.#anchor }
  }

  /** After a cancel, the same spot cannot be selected again until the gaze has left it. */
  reset() {
    this.#waitingToLeave = this.#last
    this.#clear()
  }

  /** Counts from zero again on the same spot, as when the frame around it changes size. */
  restart() {
    this.#clear()
  }

  #clear(): Dwell {
    this.#anchor = null
    return IDLE
  }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

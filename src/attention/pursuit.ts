import type { Point, Rect } from '../world/mapping.ts'
import { type Dwell, DwellDetector, type Pace } from './dwell.ts'

/** Something that can be followed, in pixels on screen. */
export interface Runner { id: number; box: Rect; /** Pixels a second, as seen. */ speed: number; lost: boolean }

export interface Chase extends Dwell {
  /** What the dwell belongs to, or null while it belongs to a place. */
  id: number | null
  /** It is out of sight, and time waits for it. */
  lost: boolean
}

/** Slower than this and a normal look at a place works, which also holds for boxes that tremble. */
const SLOW = 42
/** Following with the eyes or a hand is never exact, so a moment beside it is forgiven. */
const FORGIVEN = 380
const FORGIVEN_LATE = 650
/** Something that only crosses the gaze must not take over a look that has already settled. */
const PASSING = 300
const WAIT_FOR_LOST = 2600

/**
 * A look that belongs to an object instead of a place. While the object moves, staying with it counts as
 * looking on, and nothing else can take its place until the viewer really leaves it.
 */
export class Pursuit {
  #dwell: DwellDetector
  #radius: number
  #id: number | null = null
  #anchor: Point = { x: 0, y: 0 }
  #leftAt = 0
  #lostAt = 0
  /** Time spent waiting, which must not count as looking. */
  #waited = 0
  #last: Chase = { phase: 'idle', progress: 0, anchor: null, id: null, lost: false }
  #over = new Map<number, number>()
  /** Let go on purpose, so it has to be left before it can be chosen again. */
  #refused: number | null = null

  constructor(pace: Pace, radius: number) {
    this.#dwell = new DwellDetector(pace, radius)
    this.#radius = radius
  }

  get id() { return this.#id }

  update(point: Point | null, now: number, runners: Runner[] = []): Chase {
    this.#last = this.#next(point, now, runners)
    return this.#last
  }

  #next(point: Point | null, now: number, runners: Runner[]): Chase {
    for (const r of runners) {
      if (point && within(point, r.box, 0)) this.#over.set(r.id, this.#over.get(r.id) ?? now)
      else this.#over.delete(r.id)
    }
    if (!point) {
      this.#drop()
      return { ...this.#dwell.update(null, now), id: null, lost: false }
    }
    if (this.#refused !== null) {
      const r = runners.find((x) => x.id === this.#refused)
      if (r && within(point, r.box, this.#radius)) return { phase: 'idle', progress: 0, anchor: null, id: null, lost: false }
      this.#refused = null
    }
    if (this.#id !== null) {
      const chase = this.#follow(this.#id, point, now, runners)
      if (chase) return chase
      this.#drop()
      this.#dwell.restart()
    }
    const settled = this.#last.phase !== 'idle'
    const next = runners
      .filter((r) => !r.lost && r.speed > SLOW && within(point, r.box, 6) && now - (this.#over.get(r.id) ?? now) >= (settled ? PASSING : 0))
      // The smallest one, because the ball is meant and not the player behind it.
      .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0]
    if (next) this.begin(next.id, point)
    return { ...this.#dwell.update(next ? this.#anchor : point, now - this.#waited), id: this.#id, lost: false }
  }

  #follow(id: number, point: Point, now: number, runners: Runner[]): Chase | null {
    const runner = runners.find((r) => r.id === id)
    if (!runner || runner.lost) {
      this.#lostAt ||= now
      // Somebody who looks well away from where it was has given up on it.
      const away = runner && !within(point, runner.box, this.#radius * 3 + 60)
      this.#leftAt = away ? this.#leftAt || now : 0
      if (now - this.#lostAt > WAIT_FOR_LOST || (this.#leftAt && now - this.#leftAt > FORGIVEN_LATE)) return null
      return { ...this.#last, id, lost: true }
    }
    if (this.#lostAt) {
      this.#waited += now - this.#lostAt
      this.#lostAt = 0
      this.#leftAt = 0
    }
    const late = this.#last.phase === 'prepare' || this.#last.phase === 'lock'
    const slack = Math.max(this.#radius, Math.min(90, Math.sqrt(runner.box.w * runner.box.h) * 0.35)) * (late ? 1.3 : 1)
    if (within(point, runner.box, slack)) this.#leftAt = 0
    else {
      this.#leftAt ||= now
      if (now - this.#leftAt > (late ? FORGIVEN_LATE : FORGIVEN)) return null
    }
    return { ...this.#dwell.update(this.#anchor, now - this.#waited), id, lost: false }
  }

  /** From now on the look belongs to this object. What was already looked keeps counting. */
  begin(id: number, point: Point) {
    this.#id = id
    this.#anchor = this.#last.anchor ?? point
    this.#leftAt = 0
    this.#lostAt = 0
  }

  /** A closer look found that something else was meant, such as what somebody carries. */
  adopt(id: number) {
    if (this.#id !== null) this.#id = id
  }

  #drop() {
    this.#id = null
    this.#leftAt = 0
    this.#lostAt = 0
    this.#waited = 0
  }

  /** After a cancel, neither the same place nor the same object can be chosen until the gaze has left it. */
  reset() {
    this.#refused = this.#id
    this.#drop()
    this.#dwell.reset()
  }
  restart() {
    this.#drop()
    this.#dwell.restart()
  }
}

const within = (p: Point, r: Rect, slack: number) => p.x > r.x - slack && p.x < r.x + r.w + slack && p.y > r.y - slack && p.y < r.y + r.h + slack

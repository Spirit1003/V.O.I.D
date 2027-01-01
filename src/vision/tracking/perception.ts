import type { Point, Rect } from '../../world/mapping.ts'
import type { Outline } from '../outline.ts'
import { followPoints, greyOf, pointsIn, type Pyramid, pyramidOf, shiftOf } from './flow.ts'
import { movingThings } from './motion.ts'
import { type Budget, detectAfter } from './policy.ts'
import { steadied } from './steady.ts'
import { type Found, iou, type Tracked, Tracker } from './tracker.ts'

/** Width of the picture in which everything is followed. The detector and the segmenter get a larger one. */
export const SMALL = 320

/** The two models, so that all the decisions here can be tested without them. */
export interface Engines<Picture> {
  /** Boxes in shares of the frame. Null when no detector could be started. */
  detect: ((picture: Picture) => Found[]) | null
  trace: ((picture: Picture, at: Point) => { outline: Outline; doubt: number } | null) | null
}

export interface Scene<Picture> {
  t: number
  picture: Picture
  /** The same frame, SMALL pixels wide, in colour. */
  rgba: ArrayLike<number>
  w: number
  h: number
  gaze: Point | null
}

/** What the viewer wants followed: a track, or whatever is at a point. */
export interface Wish { at: Point; id: number | null }

export interface Seen {
  tracks: Tracked[]
  followed: number | null
  /** The edge of what is followed, in shares of its box. */
  edge: Point[] | null
  /** A place that is surely part of what is followed, in shares of its box. */
  heart: Point
  /** How fast the picture itself moves under the gaze, in frame widths a second. */
  under: number
  /** Set once a wish was tried: what came of it. */
  answer?: { wish: number; id: number | null }
  cost: Cost
}

/** Milliseconds each part of the work took. Zero when it was not done. */
export interface Cost { follow: number; detect: number; trace: number }

/** An edge that looks this undecided is not used, not even while something moves. */
const TOO_VAGUE = 0.32
const CLEAR = 0.17
/** After this many tracings that did not fit, the old edge is no longer drawn. */
const MISSES = 4

/** A detector's box is rough, so an edge that lies within it and fills a good part of it is the same thing. A cup in a hand is not. */
const sameThing = (edge: Rect, box: Rect) =>
  iou(edge, box) > 0.4 || (edge.w * edge.h > 0.28 * box.w * box.h && inside(box, { x: edge.x, y: edge.y }, 0.04) && inside(box, { x: edge.x + edge.w, y: edge.y + edge.h }, 0.04))
const inside = (b: Rect, p: Point, slack = 0) => p.x > b.x - slack && p.x < b.x + b.w + slack && p.y > b.y - slack && p.y < b.y + b.h + slack

/** Decides for each frame what is worth doing: always follow, sometimes look for objects, and trace only what somebody looks at. */
export class Perception<Picture> {
  budget: Budget
  /** Nobody is choosing anything right now, so only the numbers have to stay right. */
  idle = false
  #engines: Engines<Picture>
  #tracker = new Tracker()
  #before: Pyramid | null = null
  #beforeAt = 0
  /** Earlier frames at half size, with how far the camera had come by then. */
  #history: { t: number; pyramid: Pyramid; x: number; y: number }[] = []
  #detected = -Infinity
  #traced = -Infinity
  #edge: Point[] | null = null
  /** A place well inside what is followed, in shares of its box. */
  #heart: Point = { x: 0.5, y: 0.5 }
  #missed = 0
  #wish: (Wish & { number: number }) | null = null
  #clock: () => number

  constructor(engines: Engines<Picture>, budget: Budget, clock = () => performance.now()) {
    this.#engines = engines
    this.budget = budget
    this.#clock = clock
  }

  wish(wish: Wish, number: number) { this.#wish = { ...wish, number } }

  release() {
    this.#wish = null
    this.#tracker.followed = null
    this.#edge = null
  }

  reset() {
    this.release()
    this.#tracker.reset()
    this.#before = null
    this.#history = []
    this.#detected = -Infinity
  }

  see({ t, picture, rgba, w, h, gaze }: Scene<Picture>): Seen {
    const cost: Cost = { follow: 0, detect: 0, trace: 0 }
    const timed = <T>(part: keyof Cost, run: () => T): T => {
      const start = this.#clock()
      const out = run()
      cost[part] += this.#clock() - start
      return out
    }
    const pyramid = timed('follow', () => pyramidOf(greyOf(rgba, w, h)))
    const tracker = this.#tracker
    const found = this.#search(t, picture, pyramid, timed)
    let tracks = timed('follow', () => tracker.update({ t, pyramid, rgba }, found, cost.detect > 0 || this.#detected === t))
    timed('follow', () => this.#remember(t, pyramid))
    const under = gaze && this.#before && t - this.#beforeAt < 500 ? timed('follow', () => this.#under(gaze, pyramid, (t - this.#beforeAt) / 1000)) : 0
    this.#before = pyramid
    this.#beforeAt = t

    const answer = this.#wish && timed('trace', () => this.#grant(picture, tracks))
    // Never both models for one frame, or everything drawn would wait for them.
    if (!answer && !cost.detect && tracker.followed !== null && t - this.#traced >= this.budget.traceEvery) timed('trace', () => this.#retrace(picture, tracks))
    if (answer) this.#traced = t
    else if (cost.trace) this.#traced = t
    if (cost.trace) tracks = tracker.seen(t)
    if (tracker.followed !== null && !tracks.some((x) => x.id === tracker.followed)) this.release()
    return { tracks, followed: tracker.followed, edge: this.#edge, heart: this.#heart, under, ...(answer && { answer }), cost }
  }

  #search(t: number, picture: Picture, pyramid: Pyramid, timed: <T>(part: keyof Cost, run: () => T) => T): Found[] | null {
    const { w, h } = pyramid[0]
    const known = this.#tracker.seen(t)
    const followed = known.find((x) => x.id === this.#tracker.followed)
    const moving = this.idle ? [] : timed('follow', () => this.#moving(t, pyramid))
    const unknown = moving.some((m) => !known.some((k) => iou({ x: k.box.x * w, y: k.box.y * h, w: k.box.w * w, h: k.box.h * h }, m.box) > 0.1))
    const troubled = !this.idle && ((followed && (followed.confidence < 0.55 || followed.sight === 'hidden' || followed.sight === 'lost')) || unknown)
    const quiet = this.idle || (!followed && !moving.length && known.every((k) => k.sight === 'still'))
    const wait = detectAfter(this.budget, { troubled: !!troubled, quiet, steady: known.length > 0 && known.every((k) => k.confidence > 0.7) })
    if (this.#engines.detect && t - this.#detected >= wait) {
      this.#detected = t
      const objects = timed('detect', () => this.#engines.detect!(picture)).map((f) => ({ ...f, box: { x: f.box.x * w, y: f.box.y * h, w: f.box.w * w, h: f.box.h * h } }))
      return [...objects, ...moving.filter((m) => !objects.some((o) => iou(o.box, m.box) > 0.4))]
    }
    return moving.length ? moving : null
  }

  /** What moves by itself, compared with two earlier moments. */
  #moving(t: number, pyramid: Pyramid): Found[] {
    const ago = (least: number) => this.#history.findLast((x) => t - x.t >= least)
    const [first, second] = [ago(90), ago(210)]
    const camera = this.#tracker.camera
    if (!first || !second || first === second || t - second.t > 700) return []
    // While the view sweeps, near things shift against far ones, and all of it would seem to move.
    if (camera && Math.hypot(camera.dx, camera.dy) > 3) return []
    const last = this.#history.at(-1)!
    const since = (old: typeof last) => ({ dx: (last.x - old.x) / 2, dy: (last.y - old.y) / 2 })
    return movingThings(pyramid[1], [{ grey: first.pyramid[1], since: since(first) }, { grey: second.pyramid[1], since: since(second) }])
      .map((b): Found => ({ box: { x: b.x * 2, y: b.y * 2, w: b.w * 2, h: b.h * 2 }, score: 0.3, label: null, by: 'motion' }))
  }

  #remember(t: number, pyramid: Pyramid) {
    const last = this.#history.at(-1)
    const { camera } = this.#tracker
    // The view changed completely or was paused, so earlier frames say nothing about this one.
    if (last && t - last.t > 500) this.#history = []
    this.#history.push({ t, pyramid, x: (last?.x ?? 0) + (camera?.dx ?? 0), y: (last?.y ?? 0) + (camera?.dy ?? 0) })
    while (this.#history.length > 2 && t - this.#history[1].t > 400) this.#history.shift()
  }

  /** Whether the thing under the gaze moves, even when nobody has detected it. */
  #under(gaze: Point, pyramid: Pyramid, dt: number) {
    const { w, h } = pyramid[0]
    const points = pointsIn(this.#before![0], { x: gaze.x * w - 14, y: gaze.y * h - 14, w: 28, h: 28 }, 4, 4)
    const shift = shiftOf(followPoints(this.#before!, pyramid, points), points.length)
    return shift && shift.share > 0.4 ? Math.hypot(shift.dx, shift.dy) / w / dt : 0
  }

  /** Traces what the viewer means. It can be something the detector missed, or one part of what it found. */
  #grant(picture: Picture, tracks: Tracked[]) {
    const { at, id, number } = this.#wish!
    this.#wish = null
    const track = tracks.find((x) => x.id === id) ?? null
    const seen = this.#engines.trace?.(picture, at) ?? null
    const clear = seen && seen.doubt < CLEAR && inside(seen.outline.box, at, 0.03)
    this.#edge = null
    this.#heart = { x: 0.5, y: 0.5 }
    this.#missed = 0
    if (seen && track && seen.doubt < TOO_VAGUE && sameThing(seen.outline.box, track.box)) {
      this.#tracker.followed = track.id
      this.#take(track.id, seen.outline)
    } else if (clear) {
      const fresh = this.#tracker.seed(seen.outline.box)
      this.#tracker.followed = fresh
      if (fresh !== null) this.#take(fresh, seen.outline)
    } else this.#tracker.followed = track?.id ?? null
    return { wish: number, id: this.#tracker.followed }
  }

  #retrace(picture: Picture, tracks: Tracked[]) {
    const track = tracks.find((x) => x.id === this.#tracker.followed)
    if (!track || !this.#engines.trace) return
    const { box } = track
    const at = { x: box.x + this.#heart.x * box.w, y: box.y + this.#heart.y * box.h }
    if (at.x < 0.01 || at.y < 0.01 || at.x > 0.99 || at.y > 0.99) return
    const seen = this.#engines.trace(picture, at)
    const away = track.sight === 'hidden' || track.sight === 'lost'
    const fits = !!seen && seen.doubt < TOO_VAGUE && (away
      // Something is there again. It only counts when it has the same colours.
      ? seen.doubt < CLEAR && this.#tracker.resembles(track.id, seen.outline.box) > 0.82
      : iou(seen.outline.box, box) > 0.42 && this.#tracker.resembles(track.id, seen.outline.box) > 0.68)
    if (fits) return this.#take(track.id, seen.outline)
    if (++this.#missed >= MISSES) this.#edge = null
  }

  #take(id: number, { box, points, region }: Outline) {
    this.#tracker.refine(id, box)
    this.#edge = steadied(this.#edge, points)
    this.#missed = 0
    // The middle of a ring is not part of it, so the nearest place that is becomes the one to ask about next.
    const middle = { x: (box.x + box.w / 2) * region.w, y: (box.y + box.h / 2) * region.h }
    let near = Infinity
    for (let y = 0; y < region.h; y += 2) {
      for (let x = 0; x < region.w; x += 2) {
        if (!region.on[y * region.w + x]) continue
        const d = (x - middle.x) ** 2 + (y - middle.y) ** 2
        if (d < near) [near, this.#heart] = [d, { x: (x / region.w - box.x) / box.w, y: (y / region.h - box.y) / box.h }]
      }
    }
  }
}

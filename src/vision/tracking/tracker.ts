import { type Point, type Rect } from '../../world/mapping.ts'
import { cameraShift, followPoints, pointsIn, type Pyramid, type Shift, shiftOf } from './flow.ts'
import { alike, blend, type Colours, coloursIn } from './look.ts'

/** Something found in one frame. Nothing here says that it was there before, or what it is. */
export interface Found {
  box: Rect
  score: number
  /** The detector's rough class. Used for telling things apart, and never shown: it calls a fox a dog. */
  label: string | null
  by: 'model' | 'motion'
}

/**
 * `new`: seen too briefly to be sure. `hidden`: something is in front of it, or it is hard to see right now.
 * `lost`: out of sight, and still looked for where it should be. `back`: just found again.
 */
export type Sight = 'new' | 'still' | 'moving' | 'hidden' | 'lost' | 'back'

/** One object through time, in shares of the frame. */
export interface Tracked {
  id: number
  box: Rect
  /** Frame widths and heights a second, as seen on screen. */
  velocity: Point
  /** How fast it moves by itself, without the camera, in its own lengths a second. */
  pace: number
  sight: Sight
  /** How surely this is still the same thing in the right place, 0 to 1. */
  confidence: number
  label: string | null
  firstSeen: number
  lastSeen: number
}

export interface Frame { /** Milliseconds. Must grow. */ t: number; pyramid: Pyramid; /** The same small picture in colour. */ rgba: ArrayLike<number> }

/** One axis of a Kalman filter for something that keeps its speed. */
class Axis {
  p: number
  v = 0
  #pp = 4
  #pv = 0
  #vv = 4e4
  constructor(p: number) { this.p = p }
  predict(dt: number, push: number) {
    this.p += this.v * dt + push
    const q = ACCELERATION ** 2
    this.#pp += dt * (2 * this.#pv + dt * this.#vv) + (q * dt ** 4) / 4
    this.#pv += dt * this.#vv + (q * dt ** 3) / 2
    this.#vv += q * dt * dt
  }
  see(at: number, error: number) {
    const s = this.#pp + error * error
    const [kp, kv] = [this.#pp / s, this.#pv / s]
    const miss = at - this.p
    this.p += kp * miss
    this.v += kv * miss
    this.#vv -= kv * this.#pv
    this.#pv *= 1 - kp
    this.#pp *= 1 - kp
  }
}

interface Track {
  id: number
  x: Axis
  y: Axis
  w: number
  h: number
  /** Its usual size, which changes slowly. What is seen of it can be less, when it goes behind something. */
  full: { w: number; h: number }
  colours: Colours
  label: string | null
  by: Found['by'] | 'mask'
  hits: number
  confidence: number
  firstSeen: number
  lastSeen: number
  /** When it last overlapped something else, which is when two things can be mixed up. */
  tangled: number
  back: number
  onScreen: Point
  moving: boolean
  /** When it last moved, and how many searches in a row did not find it. */
  moved: number
  misses: number
  /** Since when it covers another one almost completely, which means that both are the same thing. */
  twin: number
}

/** Pixels per second squared, in a picture 320 wide. Enough for a ball that bounces. */
const ACCELERATION = 700
/** Milliseconds without a sight of it before it counts as hidden, and as lost. */
const HIDDEN_AFTER = 450
const LOST_AFTER = 800
const FORGET_AFTER = 2600
/** Somebody is waiting for this one. */
const FORGET_FOLLOWED_AFTER = 5000
/** A longer gap than this between frames, as after a pause, and the pictures no longer connect. */
const GAP = 1500
/** Colours at least this alike can be the same thing after it was out of sight. */
const SAME = 0.76
/** With less than this share of it in view, its last strip is easily mistaken for whatever is beside it. */
const SLIVER = 0.34
/** Its own lengths a second. Slower is standing still, because boxes always tremble a little. */
const MOVES = 0.16
/** Once moving, it has to be this much slower to count as still, or it would change with every frame. */
const STOPS = 0.07
/** In a flock or a crowd nobody can follow them all, and each one costs time. */
const MOST = 18
/** Points followed in one frame, shared by all tracks. */
const POINTS = 230

const area2 = ({ w, h }: { w: number; h: number }) => w * h
const area = (r: Rect) => area2(r)
const overlapOf = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
export const iou = (a: Rect, b: Rect) => {
  const both = overlapOf(a, b)
  return both ? both / (area(a) + area(b) - both) : 0
}
/** A tail or an arm moves outside the box of what it belongs to. */
const grown = ({ x, y, w, h }: Rect, by: number): Rect => ({ x: x - w * by, y: y - h * by, w: w * (1 + 2 * by), h: h * (1 + 2 * by) })
const boxOf = ({ x, y, w, h }: Track): Rect => ({ x: x.p - w / 2, y: y.p - h / 2, w, h })
const paceOf = (t: Track) => Math.hypot(t.x.v, t.y.v) / Math.max(4, lengthOf(t))
const lengthOf = ({ w, h }: Pick<Rect, 'w' | 'h'>) => Math.sqrt(w * h)

/** Keeps an identity for everything that moves through the picture. No timers, no DOM, no model, so it can be replayed in tests. */
export class Tracker {
  /** The one somebody is looking at. It gets more care, and is never swapped for a neighbour. */
  followed: number | null = null
  camera: Shift | null = null
  #tracks: Track[] = []
  #before: Frame | null = null
  #next = 1
  #size = { w: 1, h: 1 }

  /** `found` is null for the many frames in which nobody looked for objects. It can hold only what moves, and then nobody `searched`. */
  update(frame: Frame, found: Found[] | null, searched = found !== null): Tracked[] {
    const { w, h } = frame.pyramid[0]
    this.#size = { w, h }
    const before = this.#before
    this.#before = frame
    const dt = before ? (frame.t - before.t) / 1000 : 0
    const connected = !!before && dt > 0 && dt * 1000 < GAP
    this.camera = connected ? cameraShift(before.pyramid, frame.pyramid, this.#tracks.map(boxOf)) : null

    const boxes = new Map(this.#tracks.map((t) => [t, boxOf(t)]))
    for (const track of this.#tracks) {
      const others = this.#tracks.filter((o) => o !== track && o.hits > 1 && frame.t - o.lastSeen < HIDDEN_AFTER).map((o) => boxes.get(o)!)
      if (connected) this.#carry(track, before, frame, dt, others)
      if (others.some((o) => overlapOf(o, boxes.get(track)!) > 0.12 * Math.min(area(o), area(boxes.get(track)!)))) track.tangled = frame.t
    }
    if (found) this.#match(found, frame, searched)
    this.#tidy(frame.t)
    return this.seen(frame.t)
  }

  /** Starts following something nobody detected, such as what the viewer pointed at. The box is in shares of the frame. */
  seed(box: Rect): number | null {
    if (!this.#before) return null
    const px = this.#pixels(box)
    const track = this.#start({ box: px, score: 0.8, label: null, by: 'model' }, this.#before)
    track.by = 'mask'
    track.hits = 9
    return track.id
  }

  /** A traced edge says more exactly where something is than a detector does. */
  refine(id: number, box: Rect) {
    const track = this.#tracks.find((t) => t.id === id)
    if (!track || !this.#before) return
    const px = this.#pixels(box)
    if (area(px) < SLIVER * area2(track.full)) return
    if (this.#before.t - track.lastSeen > HIDDEN_AFTER) this.#move(track, px)
    this.#place(track, px, 0.8, 0.012 * lengthOf(px) + 0.4)
    this.#sight(track, this.#before.t, 0.9)
  }

  /** Whether what is inside a box looks like the track it might belong to. */
  resembles(id: number, box: Rect) {
    const track = this.#tracks.find((t) => t.id === id)
    if (!track || !this.#before) return 0
    const px = this.#pixels(box)
    const ratio = area(px) / area2(track.full)
    return ratio > 2.6 || ratio < SLIVER ? 0 : alike(track.colours, coloursIn(this.#before.rgba, this.#size.w, this.#size.h, px))
  }

  reset() {
    this.#tracks = []
    this.#before = null
    this.camera = null
    this.followed = null
  }

  /** Everything seen for long enough to be worth showing. */
  seen(now: number): Tracked[] {
    const { w, h } = this.#size
    return this.#tracks.filter((t) => t.id === this.followed || t.hits >= (t.by === 'motion' ? 5 : 2)).map((t) => {
      const b = boxOf(t)
      const pace = paceOf(t)
      const gone = now - t.lastSeen
      const sight: Sight = gone > LOST_AFTER ? 'lost' : gone > HIDDEN_AFTER ? 'hidden' : now - t.back < 600 ? 'back' : now - t.firstSeen < 300 ? 'new' : t.moving ? 'moving' : 'still'
      return {
        id: t.id, box: { x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h }, velocity: { x: t.onScreen.x / w, y: t.onScreen.y / h },
        pace, sight, confidence: t.confidence, label: t.label, firstSeen: t.firstSeen, lastSeen: t.lastSeen,
      }
    })
  }

  #pixels = (b: Rect): Rect => ({ x: b.x * this.#size.w, y: b.y * this.#size.h, w: b.w * this.#size.w, h: b.h * this.#size.h })

  /** Moves a track to the next frame, by what its own pixels did when that can be told, and by its speed otherwise. */
  #carry(track: Track, before: Frame, frame: Frame, dt: number, others: Rect[]) {
    const { w, h } = this.#size
    const box = boxOf(track)
    const [cx, cy] = [track.x.p, track.y.p]
    const cam = this.camera
    const push = cam ? { x: cam.dx + (cx - w / 2) * (cam.scale - 1), y: cam.dy + (cy - h / 2) * (cam.scale - 1) } : { x: 0, y: 0 }
    const visible = frame.t - track.lastSeen < HIDDEN_AFTER + dt * 1000
    track.x.predict(dt, push.x)
    track.y.predict(dt, push.y)
    if (visible) {
      const n = track.id === this.followed ? 5 : Math.min(4, Math.max(3, Math.floor(Math.sqrt(POINTS / this.#tracks.length))))
      const inner: Rect = { x: box.x + box.w * 0.1, y: box.y + box.h * 0.1, w: box.w * 0.8, h: box.h * 0.8 }
      // What lies around it, such as the person who holds it, is not in its way.
      const inTheWay = others.filter((o) => overlapOf(o, box) < 0.85 * area(box))
      const points = pointsIn(before.pyramid[0], inner, n, n, inTheWay)
      const all = followPoints(before.pyramid, frame.pyramid, points, { x: track.x.p - cx, y: track.y.p - cy })
      // Points that did not move with the background belong to the object, however few of them there are.
      const own = all.filter((m) => Math.hypot(m.to.x - m.from.x - push.x, m.to.y - m.from.y - push.y) > 0.9)
      const mine = cam && own.length >= 3 ? shiftOf(own, own.length) : null
      const shift = mine && mine.share > 0.6 && own.length >= all.length * 0.25 ? mine : shiftOf(all, points.length)
      if (shift && shift.share >= 0.35) {
        const moved: Rect = { x: box.x + shift.dx, y: box.y + shift.dy, w: box.w, h: box.h }
        const likeness = alike(track.colours, coloursIn(frame.rgba, w, h, moved))
        if (likeness > 0.6 && this.#vouched(track, frame.t)) {
          track.x.see(cx + shift.dx, 0.7)
          track.y.see(cy + shift.dy, 0.7)
          const grow = 1 + (shift.scale - 1) * 0.6
          track.w *= grow
          track.h *= grow
          this.#sight(track, frame.t, Math.min(track.confidence, 0.5 + shift.share / 2))
          if (likeness > 0.85 && frame.t - track.tangled > 400) blend(track.colours, coloursIn(frame.rgba, w, h, boxOf(track)), 0.04)
        }
      }
    }
    if (track.lastSeen !== frame.t) {
      // Nobody keeps their speed for long once they are out of sight.
      const fade = Math.exp(-dt / 0.9)
      track.x.v *= fade
      track.y.v *= fade
      track.confidence *= Math.exp(-dt / 1.6)
      if (!visible) {
        track.w += (track.full.w - track.w) * Math.min(1, dt * 4)
        track.h += (track.full.h - track.h) * Math.min(1, dt * 4)
      }
    }
    const pace = paceOf(track)
    track.moving = track.moving ? pace > STOPS : pace > MOVES
    if (track.moving) track.moved = frame.t
    track.onScreen = { x: track.onScreen.x * 0.6 + ((track.x.p - cx) / dt) * 0.4, y: track.onScreen.y * 0.6 + ((track.y.p - cy) / dt) * 0.4 }
  }

  /** Pixels that stay in place are easy to follow, and can be the ground on which something stood. So somebody has to confirm it now and then. */
  #vouched = (track: Track, now: number) =>
    track.id === this.followed || track.by === 'mask' || (track.by === 'model' ? track.misses < 6 : now - track.moved < 1500)

  #match(found: Found[], frame: Frame, searched: boolean) {
    const { w, h } = this.#size
    const seen = found.map((f) => ({ ...f, colours: coloursIn(frame.rgba, w, h, f.box) }))
    const pairs: { track: Track; at: number; score: number }[] = []
    for (const track of this.#tracks) {
      const box = boxOf(track)
      const gone = (frame.t - track.lastSeen) / 1000
      const away = gone * 1000 > HIDDEN_AFTER
      const tangled = frame.t - track.tangled < 1000
      seen.forEach((f, at) => {
        // A patch of movement is too rough to correct what is already followed well.
        if (f.by === 'motion' && !away && track.by !== 'motion') return
        const size = lengthOf(f.box)
        const ratio = area(f.box) / area(box)
        const most = f.by === 'motion' ? 6 : 3.2
        if (ratio > most || ratio < 1 / most) return
        const shared = iou(box, f.box)
        const far = Math.hypot(f.box.x + f.box.w / 2 - track.x.p, f.box.y + f.box.h / 2 - track.y.p)
        const length = Math.max(lengthOf(box), size)
        const reach = Math.min(w * 0.5, length * 0.7 + (away ? length * 0.4 + gone * (Math.hypot(track.x.v, track.y.v) + length * 0.7) : 0))
        if (shared < 0.1 && far > reach) return
        const likeness = alike(track.colours, f.colours)
        if (likeness < (away ? SAME : shared > 0.5 ? 0.3 : 0.5)) return
        const label = track.label && f.label ? (track.label === f.label ? 1 : 0) : 0.5
        const near = Math.max(0, 1 - far / reach)
        const score = (tangled ? 0.25 * shared + 0.55 * likeness : 0.55 * shared + 0.25 * likeness) + 0.1 * label + 0.1 * near - (away ? 0.15 : 0) - (f.by === 'motion' ? 0.2 : 0)
        pairs.push({ track, at, score })
      })
    }
    pairs.sort((a, b) => b.score - a.score)
    const taken = new Set<number>()
    const matched = new Set<Track>()
    for (const { track, at, score } of pairs) {
      if (taken.has(at) || matched.has(track)) continue
      // Two that fit equally well, right after a crossing: waiting is better than following the wrong one.
      if (track.id === this.followed && frame.t - track.tangled < 1000 && frame.t - track.lastSeen > HIDDEN_AFTER
        && pairs.some((p) => p.track === track && p.at !== at && !taken.has(p.at) && score - p.score < 0.05)) continue
      const f = seen[at]
      taken.add(at)
      matched.add(track)
      const traced = track.by === 'mask' && frame.t - track.lastSeen < HIDDEN_AFTER
      // Its edge was traced, and the detector may mean something larger.
      if (traced && iou(boxOf(track), f.box) > 0.45) continue
      const length = lengthOf(f.box)
      const sharp = f.by === 'motion' ? 0.2 : 0.06
      if (frame.t - track.lastSeen > HIDDEN_AFTER) {
        this.#move(track, f.box)
      }
      this.#place(track, f.box, track.hits < 3 ? 0.6 : 0.3, sharp * length + 0.5)
      track.hits++
      track.misses = 0
      if (f.by === 'model') {
        if (track.by === 'motion') track.by = 'model'
        track.label = f.label ?? track.label
      }
      this.#sight(track, frame.t, 0.5 + f.score / 2)
      if (frame.t - track.tangled > 400) blend(track.colours, f.colours, 0.15)
    }
    for (const track of this.#tracks) if (!matched.has(track) && track.by === 'model' && searched) {
      track.confidence *= 0.94
      track.misses++
    }
    seen.forEach((f, at) => {
      if (taken.has(at) || f.score < (f.by === 'model' ? 0.4 : 0)) return
      const known = this.#tracks.some((t) => {
        const box = boxOf(t)
        if (iou(box, f.box) > 0.55) return true
        if (f.by !== 'motion' || overlapOf(grown(box, t.by === 'motion' ? 0.1 : 0.25), f.box) < 0.1 * Math.min(area(f.box), area(box))) return false
        // A limb of something that moves, or a small part of something that does not. Anything larger passes in front of it.
        return t.by === 'motion' || t.moving || area(f.box) < 0.15 * area(box)
      })
      if (!known && this.#tracks.length < MOST) this.#start(f, frame, f.colours)
    })
  }

  #start(f: Found, frame: Frame, colours = coloursIn(frame.rgba, this.#size.w, this.#size.h, f.box)): Track {
    const track: Track = {
      id: this.#next++, x: new Axis(f.box.x + f.box.w / 2), y: new Axis(f.box.y + f.box.h / 2), w: f.box.w, h: f.box.h, full: { w: f.box.w, h: f.box.h }, colours, label: f.label, by: f.by,
      hits: 1, confidence: 0.4 + f.score / 2, firstSeen: frame.t, lastSeen: frame.t, tangled: -Infinity, back: -Infinity, onScreen: { x: 0, y: 0 }, moving: false, moved: frame.t, misses: 0, twin: 0,
    }
    this.#tracks.push(track)
    return track
  }

  /** Found somewhere else, so where it was expected no longer matters. */
  #move(track: Track, box: Rect) {
    ;[track.x, track.y] = [new Axis(box.x + box.w / 2), new Axis(box.y + box.h / 2)]
  }

  #place(track: Track, box: Rect, share: number, error: number) {
    track.x.see(box.x + box.w / 2, error)
    track.y.see(box.y + box.h / 2, error)
    track.w += (box.w - track.w) * share
    track.h += (box.h - track.h) * share
    track.full.w += (track.w - track.full.w) * 0.07
    track.full.h += (track.h - track.full.h) * 0.07
  }

  #sight(track: Track, t: number, confidence: number) {
    if (t - track.lastSeen > LOST_AFTER) track.back = t
    track.lastSeen = t
    track.confidence += (confidence - track.confidence) * 0.35
  }

  #tidy(now: number) {
    const { w, h } = this.#size
    // One object under two numbers. Two that only pass each other do not stay together for so long.
    const gone = new Set<Track>()
    for (const a of this.#tracks) {
      const twin = this.#tracks.find((b) => b !== a && !gone.has(b) && (b.id === this.followed || (b.id < a.id && a.id !== this.followed)) && iou(boxOf(a), boxOf(b)) > 0.65)
      if (!twin) a.twin = 0
      else if (!a.twin) a.twin = now
      else if (now - a.twin > 700) gone.add(a)
    }
    this.#tracks = this.#tracks.filter((t) => {
      if (gone.has(t)) return false
      const unseen = now - t.lastSeen
      if (t.id === this.followed) return unseen < FORGET_FOLLOWED_AFTER
      if (t.hits < (t.by === 'motion' ? 5 : 2)) return unseen < 700
      const outside = t.x.p < -t.w || t.y.p < -t.h || t.x.p > w + t.w || t.y.p > h + t.h
      return unseen < FORGET_AFTER && !(outside && unseen > 1200) && t.confidence > 0.12
    })
  }
}

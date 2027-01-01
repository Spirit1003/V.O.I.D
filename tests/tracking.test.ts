import { describe, expect, it } from 'vitest'
import { followPoints, greyOf, pointsIn, pyramidOf, shiftOf } from '../src/vision/tracking/flow.ts'
import { type Engines, Perception } from '../src/vision/tracking/perception.ts'
import { BUDGETS, detectAfter, Governor } from '../src/vision/tracking/policy.ts'
import { evenly, steadied } from '../src/vision/tracking/steady.ts'
import { type Found, iou, Tracker } from '../src/vision/tracking/tracker.ts'
import type { Rect } from '../src/world/mapping.ts'

/*
 * Small painted films in which the right answer is known for every frame.
 * The background has detail, as real ones do, and can slide to imitate a camera that turns.
 */
const [W, H] = [320, 180]
const FRAME = 1000 / 30

interface Thing { colour: [number, number, number]; w: number; h: number; at: (t: number) => { x: number; y: number } | null; label?: string | null }

/** Noise that is the same at every call, smooth enough to look like a surface. */
const noise = (x: number, y: number, seed: number) => {
  const cell = (cx: number, cy: number) => {
    const v = Math.sin(cx * 127.1 + cy * 311.7 + seed * 74.7) * 43758.5453
    return v - Math.floor(v)
  }
  const [gx, gy] = [Math.floor(x / 5), Math.floor(y / 5)]
  const [fx, fy] = [x / 5 - gx, y / 5 - gy]
  return (cell(gx, gy) * (1 - fx) + cell(gx + 1, gy) * fx) * (1 - fy) + (cell(gx, gy + 1) * (1 - fx) + cell(gx + 1, gy + 1) * fx) * fy
}

/** Worked out once, because the films use the same surfaces over and over. */
const tile = (w: number, h: number, seed: number) => {
  const v = Float32Array.from({ length: w * h }, (_, i) => noise(i % w, Math.floor(i / w), seed))
  return (x: number, y: number) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)]
    const [fx, fy] = [x - x0, y - y0]
    const at = (cx: number, cy: number) => v[(((cy % h) + h) % h) * w + (((cx % w) + w) % w)]
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  }
}
const ground = tile(640, H, 1)
const skins = [5, 6].map((seed) => tile(96, 96, seed))
const wall = tile(W, H, 9)

function paint(things: Thing[], t: number, slide = 0, walls: Rect[] = []) {
  const out = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = 70 + ground(x + slide, y) * 90
      const i = (y * W + x) * 4
      out[i] = v
      out[i + 1] = v * 0.95
      out[i + 2] = v * 0.85
      out[i + 3] = 255
    }
  }
  things.forEach(({ colour, w, h, at }, n) => {
    const p = at(t)
    if (!p) return
    for (let y = Math.max(0, Math.ceil(p.y - h / 2)); y < Math.min(H, p.y + h / 2); y++) {
      for (let x = Math.max(0, Math.ceil(p.x - w / 2)); x < Math.min(W, p.x + w / 2); x++) {
        if (((x - p.x) / (w / 2)) ** 2 + ((y - p.y) / (h / 2)) ** 2 > 1) continue
        const v = 0.65 + skins[n](x - p.x + 48, y - p.y + 48) * 0.7
        out.set([colour[0] * v, colour[1] * v, colour[2] * v, 255], (y * W + x) * 4)
      }
    }
  })
  for (const r of walls) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.set([40 + wall(x, y) * 30, 60, 50, 255], (y * W + x) * 4)
  return out
}

const boxOf = (thing: Thing, t: number): Rect | null => {
  const p = thing.at(t)
  return p && { x: p.x - thing.w / 2, y: p.y - thing.h / 2, w: thing.w, h: thing.h }
}

interface Film { things: Thing[]; seconds: number; slide?: (t: number) => number; walls?: Rect[]; /** Seconds between two searches. */ every?: number; fps?: number; follow?: number }

/** Plays a film to a tracker and notes which number each thing had in each frame. */
function play({ things, seconds, slide = () => 0, walls = [], every = 0.3, fps = 30, follow }: Film) {
  const tracker = new Tracker()
  const ids = things.map(() => [] as (number | null)[])
  const errors: number[] = []
  let next = 0
  for (let n = 0; n < seconds * fps; n++) {
    const t = n / fps
    const rgba = paint(things, t, slide(t), walls)
    let found: Found[] | null = null
    if (t >= next) {
      next = t + every
      // As a real detector, it misses by a few pixels, and it does not see what is mostly behind something.
      found = things.flatMap((thing, i): Found[] => {
        const b = boxOf(thing, t)
        const covered = b && [...walls, ...things.slice(i + 1).flatMap((o) => boxOf(o, t) ?? [])].some((o) => overlap(b, o) > 0.55 * b.w * b.h)
        if (!b || covered || b.x + b.w / 2 < 4 || b.x + b.w / 2 > W - 4) return []
        const off = (k: number) => (noise(n * 9.1, i * 31 + k * 17, 3) - 0.5) * 0.12
        return [{ box: { x: b.x + off(1) * b.w, y: b.y + off(2) * b.h, w: b.w * (1 + off(3)), h: b.h * (1 + off(4)) }, score: 0.7, label: thing.label ?? null, by: 'model' }]
      })
    }
    const seen = tracker.update({ t: 1 + t * 1000, pyramid: pyramidOf(greyOf(rgba, W, H)), rgba }, found)
    if (follow !== undefined && tracker.followed === null && t > 0.7) tracker.followed = nearest(seen, boxOf(things[follow], t)!)?.id ?? null
    things.forEach((thing, i) => {
      const b = boxOf(thing, t)
      const hit = b && nearest(seen.filter((s) => s.sight !== 'lost' && s.sight !== 'hidden'), b)
      ids[i].push(hit?.id ?? null)
      if (hit && b) errors.push(Math.hypot((hit.box.x + hit.box.w / 2) * W - b.x - b.w / 2, (hit.box.y + hit.box.h / 2) * H - b.y - b.h / 2) / Math.sqrt(b.w * b.h))
    })
  }
  return { ids, tracker, error: errors.reduce((a, b) => a + b, 0) / errors.length }
}
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const nearest = <T extends { box: Rect }>(seen: T[], b: Rect): T | null => {
  const [best] = seen.map((s) => ({ s, shared: iou({ x: s.box.x * W, y: s.box.y * H, w: s.box.w * W, h: s.box.h * H }, b) })).sort((a, c) => c.shared - a.shared)
  return best && best.shared > 0.3 ? best.s : null
}
const numbers = (ids: (number | null)[]) => [...new Set(ids.filter((id) => id !== null))]
const seenShare = (ids: (number | null)[]) => ids.filter((id) => id !== null).length / ids.length

const red: Thing = { colour: [210, 60, 50], w: 44, h: 34, at: (t) => ({ x: 40 + t * 60, y: 90 }), label: 'bird' }
const blue: Thing = { colour: [50, 90, 210], w: 44, h: 34, at: (t) => ({ x: 280 - t * 60, y: 94 }), label: 'bird' }

describe('optical flow', () => {
  it('measures a shift of the whole picture, also between two pixels', () => {
    const [a, b] = [0, 7.4].map((slide) => pyramidOf(greyOf(paint([], 0, slide), W, H)))
    const points = pointsIn(a[0], { x: 40, y: 40, w: 200, h: 100 }, 6, 4)
    const shift = shiftOf(followPoints(a, b, points), points.length)!
    expect(shift.dx).toBeCloseTo(-7.4, 0)
    expect(Math.abs(shift.dy)).toBeLessThan(0.3)
    expect(shift.share).toBeGreaterThan(0.7)
  })
  it('says nothing about a plain surface', () => {
    const flat = pyramidOf(greyOf(new Uint8ClampedArray(W * H * 4).fill(120), W, H))
    expect(pointsIn(flat[0], { x: 0, y: 0, w: W, h: H }, 6, 4)).toEqual([])
  })
})

describe('following', () => {
  it('keeps one number for something that moves, and stays on it between searches', () => {
    const { ids, error } = play({ things: [red], seconds: 3.5 })
    expect(numbers(ids[0])).toHaveLength(1)
    expect(seenShare(ids[0])).toBeGreaterThan(0.85)
    expect(error).toBeLessThan(0.12)
  })
  it('does not mix up two things that cross', () => {
    const { ids } = play({ things: [red, blue], seconds: 3.8 })
    for (const i of [0, 1]) {
      const first = ids[i].find((id) => id !== null)
      expect(ids[i].findLast((id) => id !== null)).toBe(first)
    }
    expect(numbers([ids[0].at(-1)!, ids[1].at(-1)!])).toHaveLength(2)
  })
  it('finds something again after it was behind a wall', () => {
    const { ids } = play({ things: [red], seconds: 4, walls: [{ x: 130, y: 40, w: 56, h: 100 }] })
    expect(ids[0]).toContain(null)
    expect(ids[0].at(-1)).toBe(ids[0].find((id) => id !== null))
  })
  it('never swaps the one that is followed for a neighbour, even when it leaves for good', () => {
    const leaves: Thing = { ...red, at: (t) => (t < 1.5 ? { x: 120 + t * 20, y: 90 } : null) }
    const stays: Thing = { ...blue, at: () => ({ x: 200, y: 92 }) }
    const { tracker, ids } = play({ things: [leaves, stays], seconds: 3.4, follow: 0 })
    const lost = tracker.seen(1 + 3400).find((t) => t.id === tracker.followed)!
    expect(lost.sight).toBe('lost')
    expect(lost.id).not.toBe(ids[1].at(-1))
  })
  it('gives up on something that does not come back', () => {
    const { tracker } = play({ things: [{ ...red, at: (t) => (t < 1 ? { x: 150, y: 90 } : null) }], seconds: 4.5 })
    expect(tracker.seen(1 + 4500)).toEqual([])
  })
  it('does not leave a ghost on the ground when something has gone', () => {
    const slowly: Thing = { colour: [118, 112, 100], w: 60, h: 50, at: (t) => (t < 1.5 ? { x: 160, y: 90 } : null), label: 'dog' }
    const { tracker } = play({ things: [slowly, blue], seconds: 7 })
    expect(tracker.seen(1 + 7000).filter((t) => nearest([t], { x: 130, y: 65, w: 60, h: 50 }))).toEqual([])
  })
  it('tells a turning camera from a moving object', () => {
    const still: Thing = { ...red, at: (t) => ({ x: 250 - t * 45, y: 90 }) }
    const { tracker } = play({ things: [still], seconds: 2.5, slide: (t) => t * 45 })
    const [seen] = tracker.seen(1 + 2500 - FRAME)
    expect(seen.velocity.x * W).toBeLessThan(-30)
    expect(seen.pace).toBeLessThan(0.2)
  })
  it('stays with a small fast ball that bounces', () => {
    const ball: Thing = { colour: [240, 150, 30], w: 18, h: 18, at: (t) => ({ x: 20 + t * 110, y: 150 - Math.abs(Math.sin(t * 3.2)) * 110 }), label: 'sports ball' }
    const { ids } = play({ things: [ball], seconds: 2.5, every: 0.13 })
    expect(numbers(ids[0]).length).toBeLessThanOrEqual(2)
    expect(seenShare(ids[0])).toBeGreaterThan(0.6)
  })
  it('works at a few frames a second, as when a film is studied', () => {
    const { ids } = play({ things: [red, blue], seconds: 3.6, fps: 5, every: 0 })
    for (const i of [0, 1]) expect(ids[i].findLast((id) => id !== null)).toBe(ids[i].find((id) => id !== null))
  })
  it('is fast enough for every frame', () => {
    const things = [red, blue]
    const frames = Array.from({ length: 24 }, (_, n) => paint(things, n / 30))
    const tracker = new Tracker()
    frames.slice(0, 4).forEach((rgba, n) => tracker.update({ t: 1 + n * FRAME, pyramid: pyramidOf(greyOf(rgba, W, H)), rgba }, things.map((x) => ({ box: boxOf(x, n / 30)!, score: 0.8, label: null, by: 'model' as const }))))
    const start = performance.now()
    frames.slice(4).forEach((rgba, n) => tracker.update({ t: 1 + (n + 4) * FRAME, pyramid: pyramidOf(greyOf(rgba, W, H)), rgba }, null))
    expect((performance.now() - start) / 20).toBeLessThan(16)
  })
})

describe('deciding what is worth doing', () => {
  type Shot = { t: number; rgba: Uint8ClampedArray }
  /** Counts how often each model is asked. */
  function look(things: Thing[], seconds: number, detects: boolean, during?: (p: Perception<Shot>, n: number) => void) {
    const asked = { detect: 0, trace: 0 }
    const engines: Engines<Shot> = {
      detect: detects ? ({ t }) => { asked.detect++; return things.flatMap((x) => { const b = boxOf(x, t); return b ? [{ box: { x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H }, score: 0.8, label: 'bird', by: 'model' as const }] : [] }) } : null,
      trace: null,
    }
    const p = new Perception(engines, BUDGETS.balanced)
    let last
    for (let n = 0; n < seconds * 30; n++) {
      const t = n / 30
      const rgba = paint(things, t)
      during?.(p, n)
      last = p.see({ t: 1 + t * 1000, picture: { t, rgba }, rgba, w: W, h: H, gaze: null })
      asked.trace += last.cost.trace ? 1 : 0
    }
    return { asked, last: last! }
  }
  it('looks for objects rarely when nothing moves', () => {
    expect(look([{ ...red, at: () => ({ x: 150, y: 90 }) }], 3, true).asked.detect).toBeLessThan(6)
  })
  it('looks for objects a few times a second when something moves, and never in every frame', () => {
    const { detect } = look([red], 3, true).asked
    expect(detect).toBeGreaterThan(4)
    expect(detect).toBeLessThan(20)
  })
  it('notices what moves even when no detector knows it, and does not say what it is', () => {
    const { last } = look([red], 2, false)
    expect(last.tracks).toHaveLength(1)
    expect(last.tracks[0].label).toBeNull()
    expect(nearest(last.tracks, boxOf(red, 2 - 1 / 30)!)).not.toBeNull()
  })
  it('starts from nothing after a jump to another moment', () => {
    const { last } = look([red], 1.5, true, (p, n) => { if (n === 44) p.reset() })
    expect(last.tracks).toEqual([])
  })
  it('does less when the computer is busy, and does not swing back and forth', () => {
    const g = new Governor('balanced')
    for (let s = 0; s < 5; s++) g.update(0.9, 1000 + s * 1000)
    expect(g.effort).toBe('fast')
    for (let s = 0; s < 60; s++) g.update(0.1, 7000 + s * 1000)
    expect(g.effort).toBe('fast')
    expect(detectAfter(BUDGETS.balanced, { troubled: true, quiet: false, steady: false })).toBeLessThan(detectAfter(BUDGETS.balanced, { troubled: false, quiet: true, steady: false }))
  })
})

describe('an outline that is followed', () => {
  const circle = (n: number, r: number, from = 0) => Array.from({ length: n }, (_, i) => ({ x: 0.5 + r * Math.cos(from + (i / n) * Math.PI * 2), y: 0.5 + r * Math.sin(from + (i / n) * Math.PI * 2) }))
  it('keeps its number of corners, whatever was traced', () => {
    expect(evenly(circle(37, 0.5))).toHaveLength(96)
    expect(steadied(evenly(circle(37, 0.5)), circle(211, 0.5))).toHaveLength(96)
  })
  it('does not collapse when the next tracing starts somewhere else', () => {
    const out = steadied(evenly(circle(120, 0.5)), circle(120, 0.5, 2))
    for (const p of out) expect(Math.hypot(p.x - 0.5, p.y - 0.5)).toBeGreaterThan(0.47)
  })
  it('evens out trembling, and takes over a new shape', () => {
    const before = evenly(circle(120, 0.4))
    const radius = (points: { x: number; y: number }[]) => Math.hypot(points[0].x - 0.5, points[0].y - 0.5)
    expect(radius(steadied(before, circle(120, 0.41)))).toBeLessThan(0.4075)
    expect(radius(steadied(before, circle(120, 0.49)))).toBeGreaterThan(0.48)
  })
})

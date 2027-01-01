import { describe, expect, it } from 'vitest'
import { DOUBTFUL, doubtOf, fallbackOutline, frameBox, frameOutline, traceOutline } from '../src/vision/outline.ts'

function mask(w: number, h: number, inside: (x: number, y: number) => boolean) {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = inside(x, y) ? 1 : 0
  return { data, w, h }
}
const disc = (cx: number, cy: number, r: number) => (x: number, y: number) => Math.hypot(x - cx, y - cy) < r

describe('outline', () => {
  it('boxes the object and follows its edge', () => {
    const o = traceOutline(mask(400, 200, disc(200, 100, 60)), { x: 0.5, y: 0.5 })!
    expect(o.box.x).toBeCloseTo(0.35, 1)
    expect(o.box.w).toBeCloseTo(0.3, 1)
    for (const p of o.points) expect(Math.hypot(p.x - 0.5, p.y - 0.5)).toBeCloseTo(0.5, 1)
  })
  it('keeps only the object under the gaze', () => {
    const two = mask(400, 200, (x, y) => disc(100, 100, 40)(x, y) || disc(300, 100, 70)(x, y))
    const o = traceOutline(two, { x: 0.25, y: 0.5 })!
    expect(o.box.x + o.box.w).toBeLessThan(0.4)
  })
  it('accepts a gaze resting in a small gap', () => {
    const ring = mask(400, 400, (x, y) => disc(200, 200, 90)(x, y) && !disc(200, 200, 15)(x, y))
    expect(traceOutline(ring, { x: 0.5, y: 0.5 })).not.toBeNull()
  })
  it('narrows the profile where the object is narrow', () => {
    const t = mask(300, 300, (x, y) => (y >= 50 && y < 120 && x >= 50 && x < 250) || (y >= 120 && y < 250 && x >= 130 && x < 170))
    const { profile } = traceOutline(t, { x: 0.5, y: 0.5 })!
    expect(profile.left[2]).toBeLessThan(0.05)
    expect(profile.left[40]).toBeGreaterThan(0.35)
    expect(profile.right[40]).toBeLessThan(0.65)
  })
  it('closes an object that runs off the frame', () => {
    const o = traceOutline(mask(300, 300, (x, y) => x > 200 && y > 100), { x: 0.9, y: 0.9 })!
    expect(o.box.x + o.box.w).toBeCloseTo(1, 1)
  })
  it('rejects empty, tiny and whole-frame masks', () => {
    expect(traceOutline(mask(200, 200, () => false), { x: 0.5, y: 0.5 })).toBeNull()
    expect(traceOutline(mask(400, 400, disc(200, 200, 3)), { x: 0.5, y: 0.5 })).toBeNull()
    expect(traceOutline(mask(200, 200, () => true), { x: 0.5, y: 0.5 })).toBeNull()
  })
  it('keeps the fallback region inside the frame', () => {
    const { box } = fallbackOutline({ x: 0.98, y: 0.02 }, 16 / 9)
    expect(box.x + box.w).toBeLessThanOrEqual(1)
    expect(box.y).toBeGreaterThanOrEqual(0)
  })
})

describe('trusting an edge', () => {
  const at = { x: 0.5, y: 0.5 }
  const doubt = (value: (x: number, y: number) => number) => {
    const m = mask(400, 300, () => false)
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) m.data[y * m.w + x] = value(x, y)
    return doubtOf(m, traceOutline(m, at)!)
  }
  it('trusts a clean cut, small or large', () => {
    for (const r of [22, 60, 120]) expect(doubt((x, y) => (disc(200, 150, r)(x, y) ? 0.99 : 0.01))).toBeLessThan(DOUBTFUL)
  })
  it('doubts an object lost in a haze, or one that fades out', () => {
    expect(doubt((x, y) => (disc(200, 150, 60)(x, y) ? 0.9 : x < 300 ? 0.35 : 0))).toBeGreaterThan(DOUBTFUL)
    expect(doubt((x, y) => Math.max(0, 1 - Math.hypot(x - 200, y - 150) / 120))).toBeGreaterThan(DOUBTFUL)
  })
})

describe('frames', () => {
  const wide = 16 / 9
  it('are round and centred on the gaze', () => {
    const { box, points } = frameOutline('circle', { x: 0.4, y: 0.5 }, wide, 0.3)
    expect(box.w * wide).toBeCloseTo(box.h)
    expect(box.x + box.w / 2).toBeCloseTo(0.4)
    for (const p of points) expect(Math.hypot(p.x - 0.5, p.y - 0.5)).toBeCloseTo(0.5)
  })
  it('stay inside the picture at any size, in any shape of picture', () => {
    for (const aspect of [wide, 0.5]) for (const size of [0.1, 0.6, 2]) {
      const b = frameBox({ x: 0.99, y: 0.01 }, aspect, size)
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.w).toBeLessThanOrEqual(1.000001)
      expect(b.y + b.h).toBeLessThanOrEqual(1.000001)
      expect(b.w * aspect).toBeCloseTo(b.h)
    }
  })
  it('let the text follow a circle, and keep it straight beside a square', () => {
    const [circle, square] = (['circle', 'square'] as const).map((s) => frameOutline(s, { x: 0.5, y: 0.5 }, 1, 0.5).profile.left)
    expect(circle[0]).toBeGreaterThan(0.35)
    expect(circle[24]).toBeLessThan(0.01)
    expect(square[4]).toBeLessThan(0.06)
  })
})

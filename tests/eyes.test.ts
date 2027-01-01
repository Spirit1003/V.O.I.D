import { describe, expect, it } from 'vitest'
import { DOTS, errorOf, fit, GRID_DOTS, predict, type Sample } from '../src/attention/eyes/calibration.ts'
import { Blinks, LONG_BLINK, snap, Steady, type Target } from '../src/attention/eyes/steady.ts'

const view = { w: 1440, h: 810 }
let seed = 1
const noise = (size: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * size
/** A made-up viewer: the eyes move a lot, the head hardly at all. */
const reading = (x: number, y: number, head = 0) => {
  const [h, v] = [(x - 0.5) * 2 + noise(0.04), (y - 0.5) * 2 + noise(0.06)]
  return [h, v, h * 0.8 + noise(0.05), v * 0.7 + noise(0.08), -v * 0.3, head + noise(0.01), noise(0.01), head / 3, noise(0.01), noise(0.01), h * h, v * v, h * v]
}
const samples = (from: number, to: number): Sample[] => DOTS.slice(from, to).flatMap((d) =>
  Array.from({ length: 22 }, () => ({ features: reading(d.x, d.y), at: { x: d.x * view.w, y: d.y * view.h } })))

describe('calibration', () => {
  it('finds dots it was not taught', () => {
    expect(errorOf(fit(samples(0, GRID_DOTS)), samples(GRID_DOTS, DOTS.length))).toBeLessThan(70)
  })
  it('does not throw the gaze off when the head moves a little afterwards', () => {
    const c = fit(samples(0, DOTS.length))
    const p = predict(c, reading(0.5, 0.5, 0.3))
    expect(Math.hypot(p.x - 720, p.y - 405)).toBeLessThan(120)
  })
  it('reports a large error when the eyes say nothing', () => {
    const blind = (from: number, to: number) => samples(from, to).map((s) => ({ ...s, features: s.features.map(() => noise(1)) }))
    expect(errorOf(fit(blind(0, 9)), blind(9, 13))).toBeGreaterThan(200)
  })
})

describe('steadying', () => {
  it('calms a trembling gaze', () => {
    const s = new Steady()
    const xs = Array.from({ length: 90 }, (_, i) => s.update({ x: 500 + noise(40), y: 300 }, i * 33).x).slice(30)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(45)
  })
  it('still follows a jump within a third of a second', () => {
    const s = new Steady()
    for (let i = 0; i < 30; i++) s.update({ x: 100, y: 100 }, i * 33)
    let x = 0
    for (let i = 30; i < 40; i++) x = s.update({ x: 1100, y: 100 }, i * 33).x
    expect(x).toBeGreaterThan(1000)
  })
})

describe('blinks', () => {
  it('ignores an ordinary blink and raises a long one once', () => {
    const b = new Blinks(0.6)
    expect([b.update(0.1, 0), b.update(0.9, 50), b.update(0.9, 250), b.update(0.1, 300)]).toEqual(['open', 'shut', 'shut', 'open'])
    b.update(0.9, 1000)
    expect(b.update(0.9, 1000 + LONG_BLINK)).toBe('long')
    expect(b.update(0.9, 1100 + LONG_BLINK)).toBe('shut')
  })
})

describe('snapping', () => {
  const at = (id: string, x: number, y: number, w = 120, h = 80): Target => ({ id, rect: { x, y, w, h }, control: false })
  const [a, b] = [at('a', 100, 100), at('b', 300, 100)]
  it('takes the nearest target within reach, and none beyond it', () => {
    expect(snap({ x: 250, y: 140 }, [a, b], 100, view, null)?.id).toBe('a')
    expect(snap({ x: 280, y: 140 }, [a, b], 100, view, null)?.id).toBe('b')
    expect(snap({ x: 800, y: 600 }, [a, b], 100, view, null)).toBeNull()
  })
  it('keeps the current target when the gaze drifts between two', () => {
    expect(snap({ x: 268, y: 140 }, [a, b], 100, view, 'a')?.id).toBe('a')
    expect(snap({ x: 350, y: 140 }, [a, b], 100, view, 'a')?.id).toBe('b')
  })
  it('does not let the map swallow a fact drawn on it', () => {
    const map = at('map', 0, 0, 1400, 700)
    expect(snap({ x: 160, y: 140 }, [map, a], 100, view, null)?.id).toBe('a')
    expect(snap({ x: 900, y: 500 }, [map, a], 100, view, null)?.id).toBe('map')
  })
})

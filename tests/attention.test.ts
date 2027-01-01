import { describe, expect, it } from 'vitest'
import { DwellDetector, PACES } from '../src/attention/dwell.ts'
import { coverRect, scaleAbout, toFrame, toScreen } from '../src/world/mapping.ts'

const at = (x: number, y = 100) => ({ x, y })

describe('dwell', () => {
  it('moves through every phase and reaches full progress at confirmation', () => {
    const d = new DwellDetector(PACES.deliberate, 30)
    const phases = [0, 1000, 3000, 4000, 5000].map((t) => d.update(at(100), t).phase)
    expect(phases).toEqual(['idle', 'notice', 'prepare', 'lock', 'confirm'])
    expect(d.update(at(100), 5000).progress).toBe(1)
  })
  it('tolerates jitter inside the radius', () => {
    const d = new DwellDetector(PACES.natural, 30)
    d.update(at(100), 0)
    d.update(at(120), 700)
    expect(d.update(at(85), 1600).phase).toBe('lock')
  })
  it('starts over when the gaze leaves the radius', () => {
    const d = new DwellDetector(PACES.natural, 30)
    d.update(at(100), 0)
    expect(d.update(at(100), 1600).phase).toBe('lock')
    expect(d.update(at(200), 1700).phase).toBe('idle')
    expect(d.update(at(200), 1700 + PACES.natural.notice).phase).toBe('notice')
  })
  it('does not reselect the same spot after a cancel until the gaze has left', () => {
    const d = new DwellDetector(PACES.natural, 30)
    d.update(at(100), 0)
    d.reset()
    expect(d.update(at(100), 9000).phase).toBe('idle')
    d.update(at(300), 9100)
    d.update(at(100), 9200)
    expect(d.update(at(100), 9200 + PACES.natural.confirm).phase).toBe('confirm')
  })
  it('clears when attention leaves the world', () => {
    const d = new DwellDetector(PACES.natural, 30)
    d.update(at(100), 0)
    d.update(null, 500)
    d.update(at(100), 600)
    expect(d.update(at(100), 700).phase).toBe('idle')
  })
})

describe('pointer to video mapping', () => {
  const frame = { w: 1920, h: 1080 }
  it.each([[{ w: 1440, h: 810 }], [{ w: 900, h: 1200 }], [{ w: 2000, h: 700 }]])('keeps the centre at the centre in %o', (view) => {
    const p = toFrame({ x: view.w / 2, y: view.h / 2 }, coverRect(frame, view))
    expect(p.x).toBeCloseTo(0.5)
    expect(p.y).toBeCloseTo(0.5)
  })
  it('accounts for the cropped edges in a tall window', () => {
    const p = toFrame({ x: 0, y: 0 }, coverRect(frame, { w: 900, h: 1200 }))
    expect(p.x).toBeCloseTo((2133.33 - 900) / 2 / 2133.33, 3)
    expect(p.y).toBeCloseTo(0)
  })
  it('flips a mirrored picture back and forth', () => {
    const cover = coverRect(frame, { w: 1440, h: 810 })
    expect(toFrame({ x: 360, y: 405 }, cover, true).x).toBeCloseTo(0.75)
    const box = toScreen({ x: 0.7, y: 0.2, w: 0.1, h: 0.1 }, cover, true)
    expect(box.x).toBeCloseTo(0.2 * 1440)
  })
  it('scales about the gaze without moving it', () => {
    expect(scaleAbout({ x: 90, y: 90, w: 20, h: 20 }, { x: 100, y: 100 }, 2)).toEqual({ x: 80, y: 80, w: 40, h: 40 })
  })
})

import { describe, expect, it } from 'vitest'
import { PACES } from '../src/attention/dwell.ts'
import { Pursuit, type Runner } from '../src/attention/pursuit.ts'

const pace = PACES.natural
const runner = (id: number, x: number, more: Partial<Runner> = {}): Runner => ({ id, box: { x: x - 40, y: 80, w: 80, h: 60 }, speed: 200, lost: false, ...more })
const at = (x: number, y = 110) => ({ x, y })

/** Plays a look at 50 frames a second. */
function play(p: Pursuit, from: number, to: number, scene: (t: number) => { gaze: { x: number; y: number } | null; runners: Runner[] }) {
  let last = p.update(scene(from).gaze, from, scene(from).runners)
  for (let t = from + 20; t <= to; t += 20) last = p.update(scene(t).gaze, t, scene(t).runners)
  return last
}

describe('a look at something that moves', () => {
  it('is confirmed as fast as a look at something still, though it crosses the whole screen', () => {
    const out = play(new Pursuit(pace, 34), 0, pace.confirm + 20, (t) => ({ gaze: at(100 + t * 0.3), runners: [runner(7, 100 + t * 0.3)] }))
    expect(out).toMatchObject({ phase: 'confirm', id: 7, lost: false })
  })
  it('would never be confirmed without knowing about the object', () => {
    expect(play(new Pursuit(pace, 34), 0, 5000, (t) => ({ gaze: at(100 + t * 0.3), runners: [] })).phase).toBe('idle')
  })
  it('allows for a gaze that lags behind and wanders over the object', () => {
    const out = play(new Pursuit(pace, 34), 0, 2500, (t) => ({ gaze: at(100 + t * 0.3 - 30 + Math.sin(t / 90) * 25, 110 + Math.cos(t / 70) * 25), runners: [runner(7, 100 + t * 0.3)] }))
    expect(out.phase).toBe('confirm')
  })
  it('stays with its object when another one crosses it', () => {
    const p = new Pursuit(pace, 34)
    const ids = new Set<number | null>()
    for (let t = 0; t <= 2000; t += 20) ids.add(p.update(at(100 + t * 0.2), t, [runner(1, 100 + t * 0.2), runner(2, 500 - t * 0.2, { box: { x: 480 - t * 0.2, y: 100, w: 40, h: 20 } })]).id)
    expect([...ids]).toEqual([1])
  })
  it('means the smallest thing under the gaze', () => {
    const player = runner(1, 100, { box: { x: 0, y: 0, w: 300, h: 300 } })
    expect(new Pursuit(pace, 34).update(at(100), 0, [player, runner(2, 100)]).id).toBe(2)
  })
  it('waits while the object is out of sight, and goes on where it was', () => {
    const p = new Pursuit(pace, 34)
    const before = play(p, 0, 1000, (t) => ({ gaze: at(100 + t * 0.2), runners: [runner(1, 100 + t * 0.2)] }))
    const hidden = play(p, 1020, 2000, () => ({ gaze: at(310), runners: [runner(1, 310, { lost: true })] }))
    expect(hidden).toMatchObject({ phase: before.phase, progress: before.progress, lost: true, id: 1 })
    const back = play(p, 2020, 2500, (t) => ({ gaze: at(310 + (t - 2000) * 0.2), runners: [runner(1, 310 + (t - 2000) * 0.2)] }))
    expect(back.lost).toBe(false)
    expect(back.progress).toBeLessThan(0.7)
    expect(back.progress).toBeGreaterThan(before.progress)
  })
  it('lets go when the object stays away, or when the viewer turns to something else', () => {
    const gone = new Pursuit(pace, 34)
    play(gone, 0, 1000, () => ({ gaze: at(100), runners: [runner(1, 100)] }))
    expect(play(gone, 1020, 4000, () => ({ gaze: at(100), runners: [] })).id).toBeNull()
    const left = new Pursuit(pace, 34)
    play(left, 0, 1000, () => ({ gaze: at(100), runners: [runner(1, 100)] }))
    expect(play(left, 1020, 1200, () => ({ gaze: at(400), runners: [runner(1, 100)] })).id).toBe(1)
    expect(play(left, 1220, 2000, () => ({ gaze: at(400), runners: [runner(1, 100)] })).id).toBeNull()
  })
  it('is not taken over by something that only passes', () => {
    const p = new Pursuit(pace, 34)
    play(p, 0, 700, () => ({ gaze: at(300), runners: [] }))
    const out = play(p, 720, 1100, (t) => ({ gaze: at(300), runners: [runner(1, 200 + (t - 700) * 0.6)] }))
    expect(out.id).toBeNull()
    expect(out.phase).toBe('prepare')
  })
  it('ignores a box that only trembles, so that still things work as before', () => {
    expect(play(new Pursuit(pace, 34), 0, 1000, () => ({ gaze: at(100), runners: [runner(1, 100, { speed: 15 })] })).id).toBeNull()
  })
  it('does not take the same object again after a cancel, until the gaze has left it', () => {
    const p = new Pursuit(pace, 34)
    const scene = (t: number) => ({ gaze: at(100 + t * 0.1), runners: [runner(1, 100 + t * 0.1)] })
    play(p, 0, 1000, scene)
    p.reset()
    expect(play(p, 1020, 3000, scene)).toMatchObject({ phase: 'idle', id: null })
    p.update(at(900), 3020, scene(3020).runners)
    expect(play(p, 3040, 3600, scene).id).toBe(1)
  })
  it('can turn out to be about what somebody carries', () => {
    const p = new Pursuit(pace, 34)
    const before = play(p, 0, 600, () => ({ gaze: at(100), runners: [runner(1, 100)] }))
    p.adopt(5)
    expect(p.update(at(100), 620, [runner(1, 100), runner(5, 100)])).toMatchObject({ id: 5, phase: before.phase })
  })
})

import { describe, expect, it } from 'vitest'
import { sniff } from '../src/media/import.ts'
import { type Moment, bestOf, boxAt, joined, strideFor, type Thread, worthy } from '../src/media/threads.ts'
import { Memory, type Where } from '../src/memory.ts'
import type { Look } from '../src/session.ts'
import { difference, type Glimpse, varied } from '../src/vision/evidence.ts'
import { containRect, NO_ZOOM, pull, toFrame, zoomAt, zoomedRect } from '../src/world/mapping.ts'

const bytes = (...parts: (string | number[])[]) => Uint8Array.from([...parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)), ...new Array(40).fill(0)])

describe('opening a file', () => {
  it.each([
    ['JPEG', bytes([0xff, 0xd8, 0xff, 0xe0]), 'image'], ['PNG', bytes([0x89], 'PNG\r\n'), 'image'], ['WebP', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'image'],
    ['GIF', bytes('GIF89a'), 'image'], ['AVIF', bytes([0, 0, 0, 32], 'ftypavif'), 'image'], ['MP4', bytes([0, 0, 0, 32], 'ftypisom'), 'video'],
    ['MOV', bytes([0, 0, 0, 20], 'ftypqt  '), 'video'], ['WebM', bytes([0x1a, 0x45, 0xdf, 0xa3]), 'video'],
  ])('knows a %s by its contents', (_, b, kind) => expect(sniff(b)).toEqual({ kind }))
  it.each([
    ['HEIC', bytes([0, 0, 0, 32], 'ftypheic'), /HEIC/], ['AVI', bytes('RIFF', [0, 0, 0, 0], 'AVI LIST'), /MP4/], ['an SVG, which can hold code', bytes('<svg xmlns='), /SVG/],
    ['a web page', bytes('<!DOCTYPE html>'), /not supported/], ['a program', bytes('MZ'), /not a picture/], ['a PDF', bytes('%PDF-1.7'), /PDF/], ['nothing', new Uint8Array(0), /empty/], ['only sound', bytes([0, 0, 0, 32], 'ftypM4A '), /sound/],
  ])('refuses %s and says why', (_, b, why) => expect((sniff(b) as { problem: string }).problem).toMatch(why))
})

describe('looking closer', () => {
  const view = { w: 1440, h: 810 }
  const base = containRect({ w: 900, h: 1200 }, view)
  it('shows all of a picture first', () => {
    expect(base.h).toBeCloseTo(810)
    expect(base.x).toBeGreaterThan(300)
  })
  it('keeps the point under the pointer in its place', () => {
    const p = { x: 720, y: 300 }
    const closer = zoomedRect(base, zoomAt(NO_ZOOM, 3, p, base, view))
    expect(toFrame(p, closer).x).toBeCloseTo(toFrame(p, base).x)
    expect(toFrame(p, closer).y).toBeCloseTo(toFrame(p, base).y)
  })
  it('never loses the picture, however far it is pulled, and comes back to where it began', () => {
    const closer = zoomAt(NO_ZOOM, 4, { x: 720, y: 405 }, base, view)
    const pulled = zoomedRect(base, pull(closer, 99999, -99999, base, view))
    expect(pulled.x).toBeLessThanOrEqual(0.001)
    expect(pulled.y + pulled.h).toBeCloseTo(810)
    expect(zoomedRect(base, zoomAt(closer, 0.01, { x: 0, y: 0 }, base, view))).toEqual(base)
  })
})

const RED = Float32Array.from({ length: 64 }, (_, i) => (i === 48 ? 1 : 0))
const BLUE = Float32Array.from({ length: 64 }, (_, i) => (i === 3 ? 1 : 0))
const moment = (seconds: number, x: number, more: Partial<Moment> = {}): Moment => ({ seconds, box: { x, y: 0.4, w: 0.1, h: 0.1 }, clarity: 0.5, colours: RED, pace: 0.5, ...more })
const thread = (id: number, label: string | null, ...moments: Moment[]): Thread => ({ id, label, moments, parts: [id] })

describe('an object through a film', () => {
  it('is between two looks at it, and nowhere while it is gone', () => {
    const t = thread(1, null, moment(0, 0.1), moment(1, 0.3), moment(6, 0.5))
    expect(boxAt(t, 0.5)!.x).toBeCloseTo(0.2)
    expect(boxAt(t, 3)).toBeNull()
    expect(boxAt(t, 9)).toBeNull()
    expect(boxAt(t, 6.1)!.x).toBeCloseTo(0.5)
  })
  it('is one object when it comes back looking the same', () => {
    const out = joined([thread(1, 'bird', moment(0, 0.1), moment(1, 0.2)), thread(2, 'bird', moment(3, 0.5), moment(4, 0.6))])
    expect(out).toHaveLength(1)
    expect(out[0].parts).toEqual([1, 2])
  })
  it('stays apart from another one in doubt', () => {
    const first = thread(1, 'bird', moment(0, 0.1), moment(1, 0.2))
    expect(joined([first, thread(2, 'bird', moment(3, 0.5, { colours: BLUE }))])).toHaveLength(2)
    expect(joined([first, thread(2, 'car', moment(3, 0.5))])).toHaveLength(2)
    expect(joined([first, thread(2, 'bird', moment(0.5, 0.8), moment(1.5, 0.8))]), 'both in view at once').toHaveLength(2)
    expect(joined([first, thread(2, 'bird', moment(1.2, 0.9))]), 'cannot have crossed the picture so fast').toHaveLength(2)
    expect(joined([first, thread(3, 'bird', moment(0, 0.6), moment(1, 0.6)), thread(2, 'bird', moment(3, 0.5))]), 'two that look the same').toHaveLength(3)
  })
  it('is worth a line when it is there for long and clearly', () => {
    const long = thread(1, null, ...Array.from({ length: 12 }, (_, i) => moment(i, 0.1)))
    const brief = thread(2, null, moment(0, 0), moment(1, 0))
    expect(worthy([brief, long], 5).map((t) => t.id)).toEqual([1])
    expect(bestOf(thread(1, null, moment(0, 0), moment(3, 0, { clarity: 0.9 }), moment(4, 0))).seconds).toBe(3)
  })
  it('is studied closely while it moves fast, and never beyond the budget', () => {
    expect(strideFor({ left: 20, frames: 260, pace: 2 })).toBeLessThan(strideFor({ left: 20, frames: 260, pace: 0 }))
    for (const pace of [0, 0.5, 5]) {
      let [at, frames] = [0, 100]
      for (; at < 600 && frames > 0; frames--) at += strideFor({ left: 600 - at, frames, pace })
      expect(at).toBeGreaterThanOrEqual(599.9)
    }
  })
})

describe('further frames as evidence', () => {
  const view = (seconds: number, w: number, clarity: number, colours = RED): Glimpse => ({ seconds, clarity, colours, box: { x: 0.2, y: 0.2, w, h: 0.2 } })
  it('are none when they all show the same', () => {
    expect(varied([view(0, 0.2, 0.8), view(0.3, 0.2, 0.9), view(0.6, 0.21, 0.85)], 3)).toHaveLength(1)
  })
  it('start with the clearest, and then add other sides', () => {
    expect(varied([view(0, 0.2, 0.6), view(1, 0.4, 0.7), view(2, 0.2, 0.9), view(3, 0.2, 0.7, BLUE)], 3).map((v) => v.seconds)).toEqual([2, 3, 1])
  })
  it('are left out when they are too poor to help', () => {
    expect(varied([view(0, 0.2, 0.9), view(1, 0.5, 0.2)], 3)).toHaveLength(1)
    expect(difference(view(0, 0.2, 1), view(0, 0.2, 1))).toBe(0)
  })
})

describe('what was already recognised', () => {
  const look = { identity: { name: 'Gull' } } as Look
  const where = (more: Partial<Where> = {}): Where => ({ source: 'a', track: null, thread: null, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, seconds: null, moving: false, ...more })
  it('is found again in the same place of a photo, and not in another photo', () => {
    const m = new Memory()
    m.keep(where(), look)
    expect(m.find(where({ box: { x: 0.12, y: 0.1, w: 0.2, h: 0.2 } }))?.look).toBe(look)
    expect(m.find(where({ box: { x: 0.6, y: 0.1, w: 0.2, h: 0.2 } }))).toBeNull()
    expect(m.find(where({ source: 'b' }))).toBeNull()
  })
  it('goes with the object, not with the place, when things move', () => {
    const m = new Memory()
    m.keep(where({ moving: true, track: 4 }), look)
    expect(m.find(where({ moving: true, track: 4, box: { x: 0.7, y: 0.7, w: 0.2, h: 0.2 } }))).not.toBeNull()
    expect(m.find(where({ moving: true, track: 5 })), 'another thing at the same place').toBeNull()
  })
  it('in a film belongs to its line, or to that moment, and survives a jump', () => {
    const m = new Memory()
    m.keep(where({ moving: true, seconds: 4, track: 9 }), look)
    m.drop('a', true)
    expect(m.find(where({ moving: true, seconds: 20, track: 9 })), 'numbers start again after a jump').toBeNull()
    expect(m.find(where({ moving: true, seconds: 4.1 }))).not.toBeNull()
    m.link('a', () => 77)
    expect(m.find(where({ moving: true, seconds: 20, thread: 77, box: { x: 0.8, y: 0.8, w: 0.1, h: 0.1 } }))).not.toBeNull()
    m.drop('a')
    expect(m.get()).toEqual([])
  })
  it('does not grow without end', () => {
    const m = new Memory()
    for (let i = 0; i < 40; i++) m.keep(where({ source: `s${i}` }), look)
    expect(m.get().length).toBeLessThanOrEqual(12)
  })
})

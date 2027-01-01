import { describe, expect, it } from 'vitest'
import type { Scene } from '../src/intel/compose.ts'
import { arrange, edgeAt, frameFor, GAP, MARGIN, type Shape, spread, widthOf } from '../src/ui/layout.ts'

const rows = 48
const box = (aspect: number): Shape => ({ aspect, profile: { left: Array(rows).fill(0), right: Array(rows).fill(1) } })
/** Wide on top, narrow below, like a goblet. */
const goblet: Shape = {
  aspect: 0.6,
  profile: { left: Array.from({ length: rows }, (_, i) => (i < 20 ? 0 : 0.4)), right: Array.from({ length: rows }, (_, i) => (i < 20 ? 1 : 0.6)) },
}
const blocks = (n: number, h = 110) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, h }))
const views = [{ w: 1280, h: 640 }, { w: 1440, h: 810 }, { w: 1920, h: 1080 }, { w: 1024, h: 768 }]
const scenes: Scene[] = ['plain', 'anatomy', 'territory', 'shelf', 'listen']

function run(view: { w: number; h: number }, scene: Scene, shape: Shape, n: number, h = 110) {
  const frame = frameFor(view, scene, shape)
  const list = blocks(n, h)
  const widths = Object.fromEntries(list.map((b) => [b.id, widthOf('support', frame)]))
  return { frame, widths, list, out: arrange({ frame, shape, blocks: list, widths }) }
}

describe('arrange', () => {
  for (const view of views) {
    for (const scene of scenes) {
      for (const shape of [box(0.4), box(1), box(2.4), goblet]) {
        it(`${view.w}x${view.h} ${scene} aspect ${shape.aspect}: nothing overlaps, leaves the view or gets lost`, () => {
          const { frame, widths, list, out } = run(view, scene, shape, 9)
          const boxes = Object.entries(out.placed).map(([id, p]) => ({ id, ...p, w: widths[id], h: 110 }))
          for (const a of boxes) {
            expect(a.x).toBeGreaterThanOrEqual(MARGIN - 1)
            expect(a.x + a.w).toBeLessThanOrEqual(view.w - MARGIN + 1)
            expect(a.y + a.h).toBeLessThanOrEqual(frame.bottom + 1)
            for (const b of boxes) {
              if (a.id >= b.id) continue
              expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} over ${b.id}`).toBe(true)
            }
          }
          const shown = Object.keys(out.placed)
          expect([...shown, ...out.overflow].sort()).toEqual(list.map((b) => b.id).sort())
        })
      }
    }
  }
  it('follows the silhouette inwards where the object narrows', () => {
    const frame = frameFor({ w: 1440, h: 810 }, 'plain', goblet)
    const { object } = frame
    const top = edgeAt(frame, goblet, object.y + 40, object.y + 80, 'left')
    const low = edgeAt(frame, goblet, object.y + object.h - 80, object.y + object.h - 40, 'left')
    expect(low - top).toBeGreaterThan(object.w * 0.3)
  })
  it('keeps the least important facts for the overflow', () => {
    const { out } = run({ w: 1280, h: 640 }, 'plain', box(1), 12)
    expect(out.overflow).toContain('b11')
    expect(out.placed.b0).toBeDefined()
    expect(out.placed.b1).toBeDefined()
  })
  it('lets a short fact use space a tall one could not', () => {
    const frame = frameFor({ w: 1280, h: 620 }, 'territory', box(2))
    const list = [{ id: 'title', h: 130 }, { id: 'lead', h: 90 }, { id: 'tall', h: 400 }, { id: 'short', h: 60 }]
    const widths = Object.fromEntries(list.map((b) => [b.id, 280]))
    const out = arrange({ frame, shape: box(2), blocks: list, widths })
    expect(out.overflow).toEqual(['tall'])
  })
  it('opens a fact without moving it or anything above it', () => {
    const frame = frameFor({ w: 1440, h: 810 }, 'plain', box(1))
    const list = blocks(7)
    const widths = Object.fromEntries(list.map((b) => [b.id, 280]))
    const before = arrange({ frame, shape: box(1), blocks: list, widths })
    const after = arrange({ frame, shape: box(1), blocks: list, widths, open: { id: 'b2', extra: 70 } })
    for (const id of Object.keys(before.placed)) {
      const [p, q] = [before.placed[id], after.placed[id]]
      const below = p.side === before.placed.b2.side && p.y > before.placed.b2.y
      expect(q.y - p.y, id).toBe(below ? 70 : 0)
    }
  })
  it('decides how to open a fact without looking at its measured height', () => {
    for (const shape of [box(2.4), goblet, box(0.4)]) {
      const frame = frameFor({ w: 1440, h: 810 }, 'territory', shape)
      const list = blocks(6)
      const widths = Object.fromEntries(list.map((b) => [b.id, 280]))
      for (const { id } of list) {
        const answers = [40, 90, 160, 260].map((extra) => arrange({ frame, shape, blocks: list, widths, open: { id, extra } }).clear)
        expect(new Set(answers).size, id).toBe(1)
      }
    }
  })
  it('stacks into one scrolling column on a phone and drops nothing', () => {
    const { out } = run({ w: 390, h: 800 }, 'territory', box(1), 9)
    expect(out.overflow).toEqual([])
    expect(new Set(Object.values(out.placed).map((p) => p.x)).size).toBe(1)
  })
  it('leaves the right side free for part labels', () => {
    const frame = frameFor({ w: 1440, h: 810 }, 'anatomy', box(1))
    const list = blocks(4)
    const widths = Object.fromEntries(list.map((b) => [b.id, 280]))
    const out = arrange({ frame, shape: box(1), blocks: list, widths, taken: 'right' })
    for (const [id, p] of Object.entries(out.placed)) expect(p.x + widths[id]).toBeLessThanOrEqual(frame.object.x - GAP + 1)
  })
})

describe('spread', () => {
  it('separates crowded labels, keeps their order and stays in bounds', () => {
    const heights = [40, 40, 40, 40]
    const ys = spread([300, 302, 304, 306], heights, 80, 500)
    ys.forEach((y, i) => i && expect(y - ys[i - 1]).toBeGreaterThanOrEqual(54))
    expect(ys[0]).toBeGreaterThanOrEqual(80)
    expect(ys[3] + 40).toBeLessThanOrEqual(500)
  })
  it('leaves labels at their targets when there is room', () => {
    expect(spread([100, 300], [40, 40], 0, 600)).toEqual([80, 280])
  })
})

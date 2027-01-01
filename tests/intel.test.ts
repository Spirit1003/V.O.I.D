import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { MODE_IDS, type ModeId, MODES } from '../shared/modes.ts'
import { TOPICS } from '../shared/topics.ts'
import type { CategoryId, Fact, VoiEvent } from '../shared/types.ts'
import { questionsFor } from '../server/vision/answer.ts'
import { coloursOf } from '../src/vision/palette.ts'
import { BUILT_IN } from '../src/intel/archetypes.ts'
import { compose } from '../src/intel/compose.ts'
import { mergeFacts } from '../src/intel/facts.ts'

const plan = (facts: Fact[], category: CategoryId, mode: ModeId) => compose(facts, { category, archetype: BUILT_IN.find((a) => a.id === mode)! })
const wiki = { name: 'Wikipedia', url: 'https://example.org' }
const fact = (topic: string, value: Fact['value'] = { shape: 'text', text: topic }, more: Partial<Fact> = {}): Fact => ({
  topic, label: topic, value, confidence: 0.9, source: wiki, ...more,
})
const parts: Fact['value'] = { shape: 'parts', parts: [1, 2, 3].map((n) => ({ name: `p${n}`, role: '', x: 0.5, y: n / 4 })) }
const peers: Fact['value'] = { shape: 'peers', peers: [{ name: 'a' }, { name: 'b' }] }
const places: Fact['value'] = { shape: 'places', tiles: ['a', 'b'] }
const risk = (at: number): Fact['value'] => ({ shape: 'level', steps: ['a', 'b', 'c', 'd', 'e'], at, tone: 'status' })
const palette: Fact['value'] = { shape: 'palette', colours: [{ hex: '#ff0000', share: 0.6 }, { hex: '#ffffff', share: 0.4 }] }

describe('scene', () => {
  it('comes from the mode and the data together', () => {
    const facts = [fact('parts', parts), fact('peers', peers), fact('palette', palette), fact('range', places), fact('simple')]
    const scenes = MODE_IDS.map((m) => plan(facts, 'object', m).scene)
    expect(scenes).toEqual(['territory', 'studio', 'anatomy', 'shelf', 'plain'])
  })
  it('is about listening only when something can be played', () => {
    const tracks = (preview?: string): Fact['value'] => ({ shape: 'tracks', tracks: [{ name: 'a', preview }] })
    for (const m of ['creator', 'explorer'] as const) expect(plan([fact('tracks', tracks('x.m4a')), fact('palette', palette)], 'music', m).scene).toBe('listen')
    expect(plan([fact('tracks', tracks()), fact('simple')], 'music', 'explorer').scene).toBe('plain')
  })
  it('falls back to plain when the mode has no use for what there is', () => {
    expect(plan([fact('peers', peers), fact('simple')], 'product', 'guide').scene).toBe('plain')
  })
  it('does not draw the staged fact twice', () => {
    expect(plan([fact('range', places), fact('diet')], 'animal', 'explorer').facts.map((f) => f.id)).toEqual(['diet'])
  })
})

describe('modes', () => {
  const demo = (id: string) => {
    const { events } = JSON.parse(readFileSync(`public/demo/${id}.json`, 'utf8')) as { events: VoiEvent[] }
    const facts = events.flatMap((e) => (e.t === 'facts' ? e.facts : []))
    return [...facts, fact('palette', palette)]
  }
  const seen = (facts: Fact[], category: CategoryId, mode: ModeId) => {
    const p = plan(facts, category, mode)
    return [...(p.stage ? [p.stage.id] : []), ...p.facts.map((f) => f.id)]
  }
  const scenes: [string, CategoryId][] = [['moka', 'object'], ['fox', 'animal'], ['nutella', 'product']]

  it.each(scenes)('give %s five different experiences', (id, category) => {
    const facts = demo(id)
    for (const a of MODE_IDS) for (const b of MODE_IDS) {
      if (a >= b) continue
      const [x, y] = [seen(facts, category, a), seen(facts, category, b)]
      const shared = x.filter((t) => y.includes(t))
      expect(shared.length / Math.min(x.length, y.length), `${a} and ${b} share ${shared}`).toBeLessThanOrEqual(0.5)
    }
  })
  it.each(scenes)('each have enough to say about %s without switching', (id, category) => {
    const facts = demo(id)
    for (const m of MODE_IDS) {
      const own = seen(facts, category, m).filter((t) => (MODES[m].weights[t] ?? 0) >= 0.5)
      expect(own.length, `${m}: ${own}`).toBeGreaterThanOrEqual(3)
    }
  })
  it('all warn of the same risks, and never of nothing', () => {
    const warned = MODE_IDS.map((m) => scenes.map(([id, category]) => plan(demo(id), category, m).cautions.map((c) => c.id).join()))
    for (const w of warned) expect(w).toEqual(['hazard', '', 'allergens'])
  })
  it('ask for no more than they can show', () => {
    for (const m of MODE_IDS) expect([...questionsFor(m).matchAll(/^- (\w+):/gm)].length).toBeLessThanOrEqual(30)
  })
  it('leave no topic without a mode that shows it', () => {
    const homeless = Object.keys(TOPICS).filter((t) => !TOPICS[t].safety && !MODE_IDS.some((m) => (MODES[m].weights[t] ?? 0) >= 0.45))
    expect(homeless).toEqual([])
  })
  it('show whatever there is when only a database answered', () => {
    for (const m of MODE_IDS) expect(plan([fact('summary'), fact('since')], 'object', m).facts).toHaveLength(2)
  })
  it('all lead with a serious danger, and keep a moderate one in view', () => {
    for (const m of MODE_IDS) {
      const others = Object.keys(MODES[m].weights).filter((t) => !TOPICS[t]?.safety && t !== 'materials').map((t) => fact(t))
      const estimate = { source: undefined, confidence: 0.6 }
      expect(plan([...others, fact('danger', risk(4), estimate)], 'animal', m).facts[0].id).toBe('danger')
      expect(plan([...others, fact('hazard', risk(2), estimate)], 'object', m).cautions.map((c) => c.id)).toEqual(['hazard'])
    }
  })
  it('only weigh topics that exist, and ask for the current mode first', () => {
    for (const m of MODE_IDS) {
      expect(Object.keys(MODES[m].weights).filter((t) => !TOPICS[t])).toEqual([])
      const asked = questionsFor(m)
      expect(asked.startsWith(MODES[m].label)).toBe(true)
      const topics = [...asked.matchAll(/^- (\w+):/gm)].map((x) => x[1])
      expect(new Set(topics).size).toBe(topics.length)
    }
  })
})

describe('palette', () => {
  it('finds the main colours and a small bright accent', () => {
    const pixels = Array.from({ length: 1000 }, (_, i) => (i < 600 ? [200, 30, 30, 255] : i < 950 ? [240, 240, 240, 255] : [20, 60, 200, 255])).flat()
    const colours = coloursOf(pixels)
    expect(colours.map((c) => c.hex)).toEqual(['#c81e1e', '#f0f0f0', '#143cc8'])
    expect(colours[0].share).toBeCloseTo(0.6)
  })
  it('ignores what was cut away', () => {
    expect(coloursOf(Array(400).fill([10, 200, 10, 0]).flat())).toEqual([])
  })
})

describe('merging', () => {
  it('replaces an estimate with a sourced fact in either order', () => {
    const guess = fact('lifespan', undefined, { source: undefined, confidence: 0.99 })
    const known = fact('lifespan', undefined, { confidence: 0.6 })
    expect(mergeFacts([guess, known])).toEqual([known])
    expect(mergeFacts([known, guess])).toEqual([known])
  })
  it('drops materials when ingredients are known', () => {
    expect(mergeFacts([fact('materials'), fact('ingredients')]).map((f) => f.topic)).toEqual(['ingredients'])
  })
})

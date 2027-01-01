import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { MODE_IDS } from '../shared/modes.ts'
import { INTEREST_IDS, SEMANTIC_TYPES } from '../shared/semantics.ts'
import { TOPICS } from '../shared/topics.ts'
import type { CategoryId, Fact, VoiEvent } from '../shared/types.ts'
import { type Archetype, blankArchetype, blend, BUILT_IN, copyOf, nearestMode, readArchetype, relevance } from '../src/intel/archetypes.ts'
import { compose, type Plan } from '../src/intel/compose.ts'
import { measuresOf, networkOf, timelineOf } from '../src/intel/derive.ts'
import { readingOf, SENTENCE, wordsIn } from '../src/intel/reading.ts'
import { cautionOf } from '../src/ui/Caution.tsx'
import { mergeFacts } from '../src/intel/facts.ts'
import { DEFAULT_FORMULA, evidenceOf, type Formula, problemsWith, readFormula, SIGNAL_IDS } from '../src/intel/score.ts'
import { WIDGET_IDS, widgetFor } from '../src/intel/widgets.ts'
import { type Dataset, SAMPLES } from '../src/sandbox/samples.ts'

const source = { name: 'Wikidata', url: 'https://example.org' }
const fact = (topic: string, value: Fact['value'] = { shape: 'text', text: topic }, more: Partial<Fact> = {}): Fact => ({ topic, label: topic, value, confidence: 0.9, source, ...more })
const guess = (topic: string, text: string): Fact => fact(topic, { shape: 'text', text }, { source: undefined })
const data = Object.fromEntries(SAMPLES.map(([id]) => [id, JSON.parse(readFileSync(`public/sandbox/${id}.json`, 'utf8')) as Dataset]))
const as = (id: string) => BUILT_IN.find((a) => a.id === id)!
const page = (id: string, archetype: Archetype, formula?: Formula) => compose(data[id].facts, { category: data[id].identity.category, archetype, formula })
const inView = (p: Plan) => [...(p.stage ? [p.stage.id] : []), ...p.facts.map((f) => f.id)]
const widgets = (p: Plan) => [...(p.stage ? [p.stage.widget] : []), ...[...p.facts, ...p.cautions].map((f) => f.widget)]

describe('what each sample makes possible', () => {
  it('an album can be played', () => {
    expect(page('album', as('explorer')).scene).toBe('listen')
    expect(widgets(page('album', as('creator')))).toContain('player')
  })
  it('an animal stands on its map, is heard, and is compared by size', () => {
    const explorer = page('animal', as('explorer'))
    expect(explorer.scene).toBe('territory')
    expect(widgets(explorer)).toContain('player')
    expect(widgets(page('animal', as('guide')))).toContain('scale')
  })
  it('food shows grades from structured data', () => {
    expect(widgets(page('food', as('specialist')))).toEqual(expect.arrayContaining(['profile', 'breakdown', 'safety']))
  })
  it('a camera shows its parts, and what fits', () => {
    const p = page('camera', as('specialist'))
    expect(p.scene).toBe('anatomy')
    expect(inView(p)).toContain('fits')
  })
  it('a substance shows its molecule and its hazard label', () => {
    expect(inView(page('chemical', as('specialist')))).toEqual(expect.arrayContaining(['structure', 'elements']))
    expect(page('chemical', as('specialist')).cautions.map((c) => c.id)).toEqual(['hazard'])
    expect(data.chemical.facts.filter((f) => f.topic === 'hazard' && f.source).map((f) => f.source!.name)).toEqual(['PubChem'])
  })
  it('something unknown still gets a page for everybody, without any category of its own', () => {
    for (const a of BUILT_IN) expect(inView(page('unknown', a)).length, a.id).toBeGreaterThanOrEqual(3)
  })
  it('nothing is shown that no fact supports', () => {
    for (const [id] of SAMPLES) for (const a of BUILT_IN) {
      const known = new Set(data[id].facts.map((f) => f.topic))
      for (const shown of inView(page(id, a))) expect(known.has(shown) || ['timeline', 'measures', 'network'].includes(shown), `${id}: ${shown}`).toBe(true)
    }
  })
})

describe('reasons', () => {
  it('exist for everything shown, left out, or impossible', () => {
    for (const [id] of SAMPLES) for (const a of BUILT_IN) {
      const p = page(id, a)
      for (const d of p.decisions) expect(d.reasons[0]?.length, `${id}, ${a.id}: ${d.id}`).toBeGreaterThan(10)
      const told = new Set(p.decisions.map((d) => d.id))
      for (const shown of [...(p.stage ? [p.stage] : []), ...p.facts, ...p.cautions]) expect(told.has(shown.id)).toBe(true)
      expect(new Set([...p.decisions.map((d) => d.widget)]).size).toBe(WIDGET_IDS.length)
    }
  })
  it('say why there is no map', () => {
    expect(page('album', as('explorer')).decisions.find((d) => d.id === 'none:map')?.reasons).toEqual(['No reliable geographic information is available.'])
  })
})

describe('composed facts', () => {
  it('put dates from texts and databases on one line', () => {
    const made = timelineOf([
      fact('since', { shape: 'quantity', amount: 1933, unit: 'year' }), guess('history', 'Alfonso Bialetti launched it in 1933. His son made it famous.'),
      guess('surprise', 'When Renato Bialetti died in 2016, his ashes were placed in a pot.'), guess('rules', 'Regulation 1935/2004 applies.'),
    ])!
    expect(made.fact.value).toMatchObject({ moments: [{ year: 1933, text: expect.stringContaining('famous') }, { year: 2016 }] })
    expect(made.covers.sort()).toEqual(['history', 'since', 'surprise'])
    expect(made.fact.source, 'one estimate makes the whole an estimate').toBeUndefined()
  })
  it('keep a text that is only partly told by the line', () => {
    const made = timelineOf([guess('history', 'It opened in 1889. It was painted in 1968. Nobody liked it.')])!
    expect(made.covers).toEqual([])
  })
  it('do not invent a line from one date, or from numbers that are not years', () => {
    expect(timelineOf([guess('history', 'Made in 1999.')])).toBeNull()
    expect(timelineOf([guess('history', 'It weighs 1500 kg, costs $1200 and has 1800 parts. Used since the 1920s.')])).toBeNull()
  })
  it('put three small measures side by side, and leave two alone', () => {
    const measure = (topic: string) => fact(topic, { shape: 'quantity', amount: 5, unit: 'kg' })
    expect(measuresOf(['weight', 'speed', 'lifespan'].map(measure))?.covers).toEqual(['weight', 'speed', 'lifespan'])
    expect(measuresOf(['weight', 'speed'].map(measure))).toBeNull()
  })
  it('connect people once, each with a role', () => {
    const made = networkOf([
      fact('maker', { shape: 'text', text: 'Miles Davis' }, { label: 'By' }), fact('credits', { shape: 'list', items: [{ name: 'Teo Macero (producer)' }, { name: 'Columbia (label)' }] }),
      fact('related', { shape: 'relations', items: [{ name: 'Miles Davis', how: 'performer' }] }),
    ])!
    expect(made.fact.value).toEqual({ shape: 'relations', items: [{ name: 'Miles Davis', how: 'by' }, { name: 'Teo Macero', how: 'producer' }, { name: 'Columbia', how: 'label' }] })
  })
  it('never show a fact twice', () => {
    for (const [id] of SAMPLES) for (const a of BUILT_IN) {
      const p = page(id, a)
      const ids = inView(p)
      if (ids.includes('timeline')) expect(p.facts.map((f) => f.id)).not.toContain('since')
      expect(new Set(ids).size).toBe(ids.length)
    }
  })
})

describe('a page to glance at', () => {
  const scenes = ['moka', 'fox', 'nutella'].map((id): [string, CategoryId, Fact[]] => {
    const events = (JSON.parse(readFileSync(`public/demo/${id}.json`, 'utf8')) as { events: VoiEvent[] }).events
    return [id, id === 'fox' ? 'animal' : id === 'moka' ? 'object' : 'product', events.flatMap((e) => (e.t === 'facts' ? e.facts : []))]
  })
  const all = [...SAMPLES.map(([id]): [string, CategoryId, Fact[]] => [id, data[id].identity.category, data[id].facts]), ...scenes]
  const pages = all.flatMap(([id, category, facts]) => BUILT_IN.map((a) => ({ who: `${id} as ${a.id}`, id, mode: a.id, p: compose(facts, { category, archetype: a }) })))
  const kinds = (p: Plan) => p.facts.map((f) => readingOf(f.fact))

  it('has at most six things to read, three of them short texts, and one to watch or hear', () => {
    for (const { who, p } of pages) {
      expect(kinds(p).filter((k) => k !== 'media').length, who).toBeLessThanOrEqual(6)
      expect(kinds(p).filter((k) => k === 'sentence').length, who).toBeLessThanOrEqual(3)
      expect(kinds(p).filter((k) => k === 'media').length, who).toBeLessThanOrEqual(1)
    }
  })
  it('starts with something quick, and ends with the texts', () => {
    for (const { who, p } of pages) {
      expect(kinds(p)[0], who).toBe('glance')
      if (kinds(p).includes('sentence')) expect(kinds(p).lastIndexOf('glance'), who).toBeLessThan(kinds(p).indexOf('sentence'))
    }
  })
  it('leaves nobody without quick facts', () => {
    for (const { who, p } of pages) expect(inView(p).length, who).toBeGreaterThanOrEqual(3)
  })
  it('puts what is fun and useful about an animal in front', () => {
    const fox = pages.find((x) => x.who === 'fox as explorer')!.p
    expect(fox.facts.map((f) => f.id)).toEqual(['status', 'sounds', 'lifespan', 'diet', 'surprise', 'history', 'culture'])
    expect(fox.stage?.id).toBe('range')
  })
  it('does not tell the year twice', () => {
    const p = compose([fact('since', { shape: 'quantity', amount: 1933, unit: 'year' }), guess('history', 'Launched in 1933.'), guess('surprise', 'Its maker rests in one.')], { category: 'object', archetype: as('explorer') })
    expect(p.facts.map((f) => f.id)).toEqual(['since', 'surprise'])
  })
  it('never lets a story pass for a quick fact, however short it is', () => {
    expect(readingOf(guess('surprise', 'It glows.'))).toBe('sentence')
    expect(readingOf(guess('style', 'Italian Art Deco'))).toBe('glance')
    expect(readingOf(guess('style', 'It has a long description that nobody can take in at once.'))).toBe('sentence')
  })
  it('has samples as short as a live answer has to be', () => {
    const quick = ['form', 'style', 'specs', 'limits', 'rules', 'collecting', 'analogy', 'question', 'fits', 'origin']
    for (const [id, , facts] of all) for (const f of facts) if (quick.includes(f.topic) && !f.source) expect(readingOf(f), `${id}: ${f.topic}`).toBe('glance')
  })
  it('shows only texts that keep to the length asked for', () => {
    for (const { who, p } of pages) for (const { fact: f } of p.facts) if (f.value.shape === 'text' && !f.source) expect(wordsIn(f.value.text), `${who}: ${f.value.text}`).toBeLessThanOrEqual(SENTENCE)
  })
})

describe('a warning in one line', () => {
  const risk = (at: number, detail?: string) => cautionOf(fact('danger', { shape: 'level', steps: ['Harmless', 'Low', 'Moderate', 'High', 'Deadly'], at, tone: 'status' }, { detail }))
  it('says how bad and why, and leaves a long reason for later', () => {
    expect(risk(2, 'May bite. Keep your distance.')).toEqual({ what: 'Moderate danger', why: 'May bite.' })
    expect(risk(2, 'It can carry a number of diseases that are dangerous to people and dogs.').why).toBe('')
  })
  it('names every allergen', () => {
    expect(cautionOf(fact('allergens', { shape: 'list', items: ['Milk', 'Nuts', 'Soy', 'Eggs'].map((name) => ({ name })) }))).toEqual({ what: 'Contains', why: 'Milk, Nuts, Soy, Eggs' })
  })
})

describe('safety', () => {
  const hostile: Formula = { weights: { M: 1, O: 0, E: 0, I: 0, F: 0, P: 0 }, gate: 1, penalties: { space: 1, repeat: 1, cost: 1, slow: 1, reading: 1, doubt: 1 }, widgets: { safety: { M: 0, O: 0, E: 0, I: 0, F: 0.01, P: 0 } } }
  const careless: Archetype = { ...blankArchetype(), types: { ...blankArchetype().types, safety: 0 }, widgets: { safety: { off: true, prefer: -1, evidence: 1 } }, evidence: 1, depth: 'quick' }
  const others = ['history', 'culture', 'how', 'simple', 'price', 'myth', 'care'].map((t) => fact(t))
  const danger = (at: number) => fact('danger', { shape: 'level', steps: ['a', 'b', 'c', 'd', 'e'], at, tone: 'status' }, { source: undefined, confidence: 0.4 })

  it('leads when serious and stands under the name when moderate, whatever the formula and the archetype say', () => {
    for (const a of [...BUILT_IN, careless]) for (const formula of [DEFAULT_FORMULA, hostile]) {
      const page = (at: number) => compose([...others, danger(at)], { category: 'animal', archetype: a, formula })
      expect(page(4).facts[0].id).toBe('danger')
      expect(page(3).facts[0].id).toBe('danger')
      expect(page(2).cautions.map((f) => f.id)).toEqual(['danger'])
      expect(page(2).facts.map((f) => f.id)).not.toContain('danger')
      expect([...page(1).facts, ...page(1).cautions].map((f) => f.id), 'nothing to do about a low risk').not.toContain('danger')
    }
  })
  it('keeps allergens for somebody who switched safety off', () => {
    expect(page('food', careless).cautions.map((f) => f.id)).toContain('allergens')
  })
  it('says so when another source rates a risk higher', () => {
    const [kept] = mergeFacts([danger(3), fact('danger', { shape: 'level', steps: ['none', 'Warning', 'Danger'], at: 1, tone: 'status' }, { source })])
    expect(kept.disputed).toBe('The AI rates it higher: d.')
  })
})

describe('contradictions and evidence', () => {
  const weigh = (amount: number, unit: string, by?: string) => fact('weight', { shape: 'quantity', amount, unit }, { source: by ? { name: by } : undefined })
  it('are reported in the same unit, and only when they matter', () => {
    expect(mergeFacts([weigh(5, 'kg', 'Wikidata'), weigh(9000, 'g')])[0]).toMatchObject({ source: { name: 'Wikidata' }, disputed: 'The AI says 9,000 g.' })
    expect(mergeFacts([weigh(5, 'kg', 'Wikidata'), weigh(5200, 'g')])[0].disputed).toBeUndefined()
  })
  it('keeps the source and the match apart', () => {
    expect(evidenceOf(weigh(1, 'kg', 'PubChem'))).toBeGreaterThan(evidenceOf(weigh(1, 'kg', 'UPCitemdb')))
    expect(evidenceOf(weigh(1, 'kg', 'PubChem'))).toBeGreaterThan(evidenceOf({ ...weigh(1, 'kg', 'PubChem'), confidence: 0.2 }))
  })
})

describe('archetypes', () => {
  it('that only want sources get no estimates, except warnings', () => {
    const strict = { ...copyOf(as('explorer')), evidence: 0.6 }
    for (const f of page('animal', strict).facts) if (!TOPICS[f.id]?.safety) expect(f.fact.source, f.id).toBeTruthy()
  })
  it('a copy shows the same page until something is changed', () => {
    for (const [id] of SAMPLES) for (const a of BUILT_IN) expect(inView(page(id, copyOf(a)))).toEqual(inView(page(id, a)))
  })
  it('change the page when a meaning matters more', () => {
    const base = copyOf(as('explorer'))
    const trader = { ...base, types: { ...base.types, price: 1 } }
    const worth = (a: Archetype) => inView(page('antique', a)).filter((t) => TOPICS[t]?.type === 'price').length
    expect(worth(base)).toBe(0)
    expect(worth(trader)).toBeGreaterThanOrEqual(2)
  })
  it('made from nothing follow their meanings and their interests', () => {
    const none = blankArchetype()
    const producer: Archetype = { ...none, types: { ...none.types, 'media.audio': 1, price: 0 } }
    expect(page('album', producer).scene).toBe('listen')
    expect(inView(page('album', producer))).not.toContain('price')
    const curious = { ...none, interests: { ...none.interests, surprising: 1 } }
    expect(relevance(curious, 'myth')).toBeGreaterThan(relevance(none, 'myth'))
    expect(relevance(curious, 'price')).toBe(relevance(none, 'price'))
  })
  it('can switch a widget off, and pull one up', () => {
    const off = { ...copyOf(as('explorer')), widgets: { map: { off: true } } }
    const p = page('building', off)
    expect(p.scene).not.toBe('territory')
    expect(p.decisions.find((d) => d.id === 'place')?.reasons[0]).toMatch(/switched off/)
    const at = (prefer: number) => page('building', { ...copyOf(as('explorer')), widgets: { insight: { prefer } } }).decisions.find((d) => d.id === 'surprise')!.score!.total
    expect(at(1)).toBeGreaterThan(at(0))
    expect(at(0)).toBeGreaterThan(at(-1))
  })
  it('of more depth show more', () => {
    const count = (depth: Archetype['depth']) => page('animal', { ...copyOf(as('explorer')), depth }).facts.length
    expect(count('quick')).toBeLessThan(count('deep'))
  })
  it('blended want what either of them wants', () => {
    const both = blend(as('trader'), as('guide'))
    for (const t of SEMANTIC_TYPES) expect(both.types[t]).toBe(Math.max(as('trader').types[t], as('guide').types[t]))
  })
  it('are read back exactly, and garbage is refused', () => {
    const mine = { ...copyOf(as('creator')), name: 'Producer', widgets: { player: { prefer: 0.8, room: 'large' as const } } }
    expect(readArchetype(JSON.parse(JSON.stringify(mine)))).toEqual(mine)
    for (const x of [null, 3, 'x', [], {}, { name: 'x' }]) expect(readArchetype(x)).toBeNull()
    const odd = readArchetype({ id: 'explorer', name: 'Odd', types: { price: 99, time: 'x' }, widgets: { map: { prefer: -7 }, nonsense: {} }, visual: Infinity })!
    expect(odd).toMatchObject({ types: { price: 1, time: 0.5 }, widgets: { map: { prefer: -1 } }, visual: 0 })
    expect(odd.id, 'a file cannot replace what comes with the app').not.toBe('explorer')
  })
  it('know the mode that is closest to them', () => {
    for (const m of MODE_IDS) expect(nearestMode({ ...as(m), id: 'own', base: undefined })).toBe(m)
  })
})

describe('the formula', () => {
  it('is the plain weighted sum when the gate is open', () => {
    const { decisions } = page('camera', as('trader'), { ...DEFAULT_FORMULA, gate: 0, penalties: { space: 0, repeat: 0, cost: 0, slow: 0, reading: 0, doubt: 0 } })
    const { score } = decisions.find((d) => d.id === 'authenticity')!
    const { M, O, E, I, F, P } = score!.signals
    expect(score!.total).toBeCloseTo(0.25 * M + 0.2 * O + 0.2 * E + 0.15 * I + 0.1 * F + 0.1 * P)
  })
  it('does not care whether the weights add up to 1', () => {
    const doubled = { ...DEFAULT_FORMULA, weights: Object.fromEntries(SIGNAL_IDS.map((s) => [s, DEFAULT_FORMULA.weights[s] * 2])) as Formula['weights'] }
    for (const a of BUILT_IN) expect(inView(page('camera', a, doubled))).toEqual(inView(page('camera', a)))
  })
  it('changes the order when a weight changes, for one widget too', () => {
    const total = (formula: Formula) => page('building', as('explorer'), formula).decisions.find((d) => d.id === 'film')!.score!.total
    expect(total({ ...DEFAULT_FORMULA, widgets: { player: { I: 1 } } })).toBeGreaterThan(total(DEFAULT_FORMULA))
  })
  it('is refused when it cannot rank anything', () => {
    const none = { ...DEFAULT_FORMULA, weights: { M: 0, O: 0, E: 0, I: 0, F: 0, P: 0 } }
    expect(problemsWith(DEFAULT_FORMULA)).toEqual([])
    expect(problemsWith(none)).toHaveLength(1)
    expect(readFormula(none)).toEqual(DEFAULT_FORMULA)
    expect(readFormula({ weights: { M: 'x', O: -4, E: 0.9 }, gate: NaN })).toMatchObject({ weights: { M: 0.25, O: 0, E: 0.9 }, gate: 0.8 })
  })
  it('keeps the archetypes apart, which is what the gate is for', () => {
    const shared = (gate: number) => {
      let sum = 0
      for (const [id] of SAMPLES) for (const a of BUILT_IN) for (const b of BUILT_IN) {
        if (a.id >= b.id) continue
        const [x, y] = [a, b].map((v) => inView(page(id, v, { ...DEFAULT_FORMULA, gate })))
        sum += x.filter((t) => y.includes(t)).length / Math.min(x.length, y.length)
      }
      return sum / SAMPLES.length / 10
    }
    expect(shared(0.8)).toBeLessThan(shared(0))
  })
  it('is worked out fast enough to follow a slider', () => {
    page('animal', as('explorer'))
    const start = performance.now()
    for (let i = 0; i < 50; i++) page('animal', as('explorer'))
    expect((performance.now() - start) / 50).toBeLessThan(8)
  })
})

describe('the vocabulary', () => {
  it('gives every topic a meaning and a reason', () => {
    for (const [id, t] of Object.entries(TOPICS)) {
      expect(SEMANTIC_TYPES, id).toContain(t.type)
      expect(t.about.length, id).toBeGreaterThan(0)
      for (const i of t.about) expect(INTEREST_IDS).toContain(i)
    }
  })
  it('shows a fact nobody has thought of yet', () => {
    const strange = fact('orbit', { shape: 'text', text: 'Circles the Sun every 76 years.' })
    expect(widgetFor(strange).widget).toBe('insight')
    expect(compose([strange], { category: 'object', archetype: as('explorer') }).facts).toHaveLength(1)
  })
})

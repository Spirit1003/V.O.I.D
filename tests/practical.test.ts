import { describe, expect, it } from 'vitest'
import { pathsIn, pickIcon } from '../server/providers/figures.ts'
import { createReader, moodFact } from '../server/vision/answer.ts'
import { MODE_IDS } from '../shared/modes.ts'
import type { Fact, Identity } from '../shared/types.ts'
import { speech } from '../src/intel/speech.ts'
import { BUILT_IN } from '../src/intel/archetypes.ts'
import { compose } from '../src/intel/compose.ts'
import { formFor } from '../src/ui/Size.tsx'
import { type Gains, readLight, relight } from '../src/vision/light.ts'
import { paletteGap } from '../src/vision/palette.ts'

const plan = (facts: Fact[], category: Identity['category'], mode: string) => compose(facts, { category, archetype: BUILT_IN.find((a) => a.id === mode)! })

describe('a shape for the size', () => {
  const tall = { metres: 1.8, axis: 'height' as const }
  it('is a whole person for a person, even when only a face was seen', () => {
    expect(formFor('person', true, 0.9, null, tall).by).toBe('person')
  })
  it('is the own outline only when all of it was in the picture', () => {
    expect(formFor('object', true, 0.7, 1, tall)).toEqual({ by: 'outline', aspect: 0.7 })
    expect(formFor('object', false, 0.7, 1.2, tall)).toEqual({ by: 'figure', aspect: 1.2 })
  })
  it('is a box with the real proportions when nothing better is known', () => {
    expect(formFor('object', false, 0.7, null, { metres: 0.7, axis: 'height', across: 0.56 })).toEqual({ by: 'box', aspect: expect.closeTo(0.8) })
    expect(formFor('object', false, 0.7, null, { metres: 4, axis: 'length', across: 1.3 }).aspect).toBeCloseTo(4 / 1.3)
  })
})

describe('silhouettes', () => {
  it('finds the solid drawing of the thing itself', () => {
    expect(pickIcon(['ph:hoodie', 'ph:hoodie-bold', 'ph:hoodie-fill', 'game-icons:hoodie'], 'Hoodie')).toBe('game-icons:hoodie')
    expect(pickIcon(['ph:chair-light', 'ph:chair-fill'], 'chairs')).toBe('ph:chair-fill')
    expect(pickIcon(['game-icons:moka-pot', 'mdi:pot'], 'Moka pot')).toBe('game-icons:moka-pot')
  })
  it('does not take a car wash for a car, or a line drawing for a shape', () => {
    expect(pickIcon(['mdi:car-wash', 'mdi:car-outline', 'mdi:car-off', 'tabler:car'], 'car')).toBeNull()
  })
  it('shows long things from the side', () => {
    expect(pickIcon(['mdi:car', 'mdi:car-side'], 'car', true)).toBe('mdi:car-side')
    expect(pickIcon(['mdi:car', 'mdi:car-side'], 'car')).toBe('mdi:car')
  })
  it('lets nothing but path data into the page', () => {
    expect(pathsIn('<g transform="translate(0,9) scale(0.1,-0.1)"><path d="M0 0h1\nv1z"/></g>')).toEqual({ paths: ['M0 0h1 v1z'], transform: 'translate(0,9) scale(0.1,-0.1)' })
    expect(pathsIn('<path d="M0 0"/><script>alert(1)</script>')).toEqual({ paths: ['M0 0'], transform: undefined })
    expect(pathsIn('<path d="M0 0 url(javascript:x)"/>')).toBeNull()
    expect(pathsIn('<path stroke="currentColor" d="M0 0h1"/>')).toBeNull()
  })
})

describe('mood', () => {
  const angry = moodFact({ level: 3, signs: 'raised fist, lowered brows', advice: 'keep your distance' })!
  const other = (topic: string): Fact => ({ topic, label: topic, value: { shape: 'text', text: topic }, confidence: 0.95, source: { name: 'x' } })
  const others = ['range', 'history', 'tracks', 'palette', 'parts', 'how', 'peers', 'price', 'simple', 'myth'].map(other)

  it('leads in every mode when somebody looks angry, with the advice in plain sight', () => {
    expect(angry.value).toMatchObject({ steps: expect.arrayContaining(['Angry']), at: 3, note: 'Raised fist, lowered brows. Keep your distance.' })
    for (const m of MODE_IDS) expect(plan([...others, angry], 'object', m).facts[0].id).toBe('mood')
  })
  it('does not take up room when all is calm', () => {
    const calm = moodFact({ level: 0, signs: 'smiling' })!
    expect(plan([...others, calm], 'object', 'trader').facts.map((f) => f.id)).not.toContain('mood')
  })
  it('is silent without a reading', () => {
    for (const mood of [undefined, {}, { level: null }, { level: 9 }]) expect(moodFact(mood)).toBeNull()
  })
  it('is told before everything else', () => {
    const topics: string[] = []
    const read = createReader({ identity: () => {}, facts: (f) => topics.push(...f.map((x) => x.topic)) })
    read({ name: 'Hoodie', category: 'object', sizeMetres: 0.7, sizeAxis: 'height', sizeAcross: 0.6, mood: { level: 3 }, parts: [] }, false)
    expect(topics).toEqual(['mood', 'size'])
  })
  it('does not warn of somebody in a picture', () => {
    const facts: Fact[] = []
    createReader({ identity: () => {}, facts: (f) => facts.push(...f) })({ name: 'Boxer', category: 'person', shownOn: 'poster', sizeAxis: 'height', mood: { level: 3 }, parts: [] }, true)
    expect(facts).toEqual([])
  })
  it('is never lost or cut in half, wherever it stands in the answer', () => {
    const facts: Fact[] = []
    const read = createReader({ identity: () => {}, facts: (f) => facts.push(...f) })
    const start = { name: 'Hoodie', category: 'object', sizeAxis: 'height', parts: [], facts: [] }
    read(start, false)
    read({ ...start, mood: { level: 3 } }, false)
    expect(facts).toEqual([])
    read({ ...start, mood: { level: 3, signs: 'raised fist' } }, true)
    expect(facts.map((f) => f.value)).toMatchObject([{ at: 3, note: 'Raised fist.' }])
  })
})

describe('light', () => {
  const linear = (c: number) => (c / 255) ** 2.2
  const encoded = (v: number) => Math.min(255, 255 * v ** (1 / 2.2))
  /** A grey wall, white paper and a red cup, seen in some light. */
  const scene = (light: Gains) => Uint8ClampedArray.from([[120, 120, 120], [225, 225, 225], [170, 40, 35]].flatMap((c) => Array.from({ length: 200 }, () => [...c.map((v, i) => encoded(linear(v) * light[i])), 255]).flat()))
  const correct = (light: Gains) => {
    const pixels = scene(light)
    relight(pixels, readLight(pixels))
    return [...pixels.slice(400 * 4, 400 * 4 + 3)]
  }
  it('gives a red cup back its red, in the dark and under a lamp', () => {
    const plain = correct([1, 1, 1])
    for (const light of [[0.2, 0.2, 0.2], [1, 0.8, 0.5], [0.3, 0.22, 0.14], [0.6, 0.75, 0.95]] as Gains[]) {
      correct(light).forEach((v, i) => expect(Math.abs(v - plain[i]), `${light}: ${correct(light)} instead of ${plain}`).toBeLessThan(26))
    }
  })
  it('does not take a coloured room for coloured light', () => {
    const green = Uint8ClampedArray.from(Array.from({ length: 300 }, () => [40, 200, 60, 255]).flat())
    const [r, g, b] = readLight(green)
    expect(r / g).toBeCloseTo(1)
    expect(b / g).toBeCloseTo(1)
  })
})

describe('known colours', () => {
  const of = (...hex: string[]) => hex.map((h) => ({ hex: h, share: 1 / hex.length }))
  it('tells the same thing in the shade from the same thing in another colour', () => {
    const shade = paletteGap(of('#6b1f1c', '#8f8f8f'), of('#7d2623', '#a5a5a5'))
    const other = paletteGap(of('#6b1f1c', '#8f8f8f'), of('#1c3f6b', '#a5a5a5'))
    expect(shade).toBeLessThan(0.06)
    expect(other).toBeGreaterThan(0.15)
  })
})

describe('telling somebody', () => {
  it('reads a warning aloud before the explanation', () => {
    const hoodie: Identity = { name: 'Hoodie', category: 'object', kind: '', confidence: 1, couldAlsoBe: [], searchQuery: 'hoodie' }
    const facts = [moodFact({ level: 3, signs: 'raised fist', advice: 'step back' })!, { topic: 'simple', label: '', value: { shape: 'text', text: 'Warm clothes.' }, confidence: 1 } as Fact]
    expect(speech(hoodie, facts)).toBe('Hoodie. Angry. Raised fist. Step back. Warm clothes.')
  })
})

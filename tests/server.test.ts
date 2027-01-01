import { describe, expect, it } from 'vitest'
import type { Fact, Identity } from '../shared/types.ts'
import { createReader } from '../server/vision/answer.ts'
import { parsePartial } from '../server/partial-json.ts'
import { parseIngredients, pickConcern, pickItem } from '../server/providers/catalogue.ts'
import { summarisePrices } from '../server/providers/prices.ts'
import { tidy } from '../server/providers/wikimedia.ts'
import { isOwner } from '../server/retrieve.ts'

const reply = {
  name: 'Moka pot, "classic"', kind: 'stovetop coffee maker', category: 'object', aisle: 'other', confidence: 0.93, couldAlsoBe: ['Percolator'],
  brand: null, scientificName: null, wikipediaTitle: 'Moka pot', searchQuery: 'moka pot', sizeMetres: 0.2, sizeAxis: 'height',
  parts: [{ name: 'Spout', role: 'Pours, {neatly}', x: 200, y: 180 }, { name: 'Handle', role: 'Stays cool', x: 800, y: 300 }],
  peers: [{ name: 'AeroPress', note: 'Cleaner cup', priceUsd: 40 }, { name: 'French press', note: 'Fuller body', priceUsd: 25 }],
  facts: [
    { topic: 'hazard', form: 'risk', risk: 2, text: 'Hot steam.', confidence: 0.8 },
    { topic: 'care', form: 'text', text: 'Rinse, no soap.', confidence: 0.8 },
    { topic: 'question', form: 'text', text: 'Why does it gurgle?', detail: 'Steam.', confidence: 0.8 },
    { topic: 'price', form: 'range', low: 25, high: 45, unit: 'USD', confidence: 0.6 },
  ],
}

describe('streamed JSON', () => {
  const whole = JSON.stringify(reply)
  it('never throws and never invents a value at any cut point', () => {
    for (let i = 0; i <= whole.length; i++) {
      const got = parsePartial(whole.slice(0, i)) as any
      if (got?.name !== undefined) expect(got.name).toBe(reply.name)
      for (const [n, f] of (got?.facts ?? []).entries()) for (const k of Object.keys(f)) expect(f[k]).toEqual((reply.facts[n] as any)[k])
    }
  })
  it('names the object early and sends every fact exactly once', () => {
    let identity: Identity | undefined
    let namedAt = 0
    const facts: Fact[] = []
    const read = createReader({ identity: (i) => { identity = i }, facts: (f) => facts.push(...f) })
    for (let i = 1; i <= whole.length; i++) {
      read(parsePartial(whole.slice(0, i)) as any, false)
      if (identity && !namedAt) namedAt = i
    }
    read(JSON.parse(whole), true)
    expect(identity).toMatchObject({ name: reply.name, wikipediaTitle: 'Moka pot', searchQuery: 'moka pot', category: 'object' })
    expect(identity!.brand).toBeUndefined()
    expect(namedAt / whole.length).toBeLessThan(0.45)
    expect(facts.map((f) => f.topic).sort()).toEqual(['care', 'hazard', 'parts', 'peers', 'price', 'question', 'size'])
    expect(facts.every((f) => !f.source)).toBe(true)
    expect(facts.find((f) => f.topic === 'question')!.detail).toBe('Steam.')
    expect(facts.find((f) => f.topic === 'parts')!.value).toMatchObject({ parts: [{ x: 0.2, y: 0.18 }, { x: 0.8, y: 0.3 }] })
  })
  it('survives a reply cut off by a token limit', () => {
    const facts: Fact[] = []
    const read = createReader({ identity: () => {}, facts: (f) => facts.push(...f) })
    expect(read(parsePartial(whole.slice(0, whole.indexOf('"price"'))) as any, true)).toBe(true)
    expect(facts.some((f) => f.topic === 'hazard')).toBe(true)
  })
})

describe('providers', () => {
  it('reads ingredients with nested brackets, percentages and decimals', () => {
    expect(parseIngredients('sugar, vegetable oil (palm*), hazelnuts (13%), skim milk powder (8.7%), emulsifier (lecithins) (soy), vanillin: an artificial flavor.')).toEqual([
      { name: 'Sugar', share: undefined }, { name: 'Vegetable oil', share: undefined }, { name: 'Hazelnuts', share: 13 },
      { name: 'Skim milk powder', share: 8.7 }, { name: 'Emulsifier', share: undefined }, { name: 'Vanillin', share: undefined },
    ])
  })
  it('compares alternatives on the worst nutrient', () => {
    expect(pickConcern({ sugars_100g: 56, 'saturated-fat_100g': 10, salt_100g: 0.1 }).axis.label).toBe('sugar')
    expect(pickConcern({ sugars_100g: 1, 'saturated-fat_100g': 3, salt_100g: 4 }).axis.label).toBe('salt')
  })
  it('prefers the complete record and rejects unrelated ones', () => {
    const full = { code: '2', product_name: 'Nutella', nutriments: { sugars_100g: 56 }, ingredients_text_en: 'sugar', nutriscore_grade: 'e' }
    expect(pickItem([{ code: '1', product_name: 'Nutella' }, full], 'Nutella')?.code).toBe('2')
    expect(pickItem([{ code: '1', product_name: 'Peanut butter' }], 'Nutella')).toBeUndefined()
  })
  it('ignores bundles and one wild price, and dates old offers', () => {
    const offer = (price: number) => ({ merchant: 'Shop', price, currency: '', condition: 'New', updated_t: Date.UTC(2023, 8) / 1000 })
    const fact = summarisePrices(
      [{ title: 'Moka Express bundle', brand: '', offers: [offer(400)] }, { title: 'Moka Express 3 cup', brand: '', offers: [30, 32, 34, 36, 900].map(offer) }],
      'moka express', Date.UTC(2026, 11),
    )!
    expect(fact.value).toMatchObject({ low: 32, high: 36 })
    expect(fact.label).toBe('Asking price in 2023')
    expect(fact.confidence).toBeLessThan(0.6)
  })
  it('does not take an article about the whole for one about the part', () => {
    expect(isOwner('Porsche 911', 'Front fender of a Porsche 911 2.0 Coupé')).toBe(true)
    expect(isOwner('Fender (vehicle)', 'Front fender of a Porsche 911')).toBe(false)
    expect(isOwner('The Dark Side of the Moon', 'The Dark Side of the Moon')).toBe(false)
    expect(isOwner('Porsche 911', 'Porsche 911')).toBe(false)
  })
  it('removes pronunciation guides but keeps useful brackets', () => {
    expect(tidy('Nutella (UK:  nuh-TEL-ə, US: noo-TEL-ə; stylized in all lowercase) is a spread.')).toBe('Nutella is a spread.')
    expect(tidy('The red fox (Vulpes vulpes) is a fox.')).toBe('The red fox (Vulpes vulpes) is a fox.')
  })
})

import { describe, expect, it } from 'vitest'
import { nutrientBars } from '../server/providers/catalogue.ts'
import { elementShares, ghsHazard, moleculeFrom } from '../server/providers/chemistry.ts'
import { introMoments, momentsIn, tidy } from '../server/providers/wikimedia.ts'
import { toFact } from '../server/vision/answer.ts'
import { momentsFrom, thinned } from '../shared/moments.ts'
import { freshnessOf } from '../shared/sources.ts'
import { normalise } from '../shared/units.ts'
import { along } from '../src/ui/stages/Timeline.tsx'
import { asHeavyAs } from '../src/ui/figures.tsx'

describe('chemistry', () => {
  /** Ethanol: two carbons and an oxygen, with their hydrogens. */
  const ethanol = {
    atoms: { aid: [1, 2, 3, 4, 5, 6, 7, 8, 9], element: [8, 6, 6, 1, 1, 1, 1, 1, 1] },
    bonds: { aid1: [1, 1, 2, 2, 2, 3, 3, 3], aid2: [2, 9, 3, 4, 5, 6, 7, 8], order: [1, 1, 1, 1, 1, 1, 1, 1] },
    coords: [{ aid: [1, 2, 3, 4, 5, 6, 7, 8, 9], conformers: [{ x: [3, 2, 1, 2, 2, 1, 1, 0, 4], y: [0, 0.5, 0, 1, 1, 0, 0, 0, 0.5] }] }],
  }
  it('folds hydrogen into its neighbours, the way chemists draw', () => {
    const m = moleculeFrom(ethanol, 'C2H6O')!
    expect(m.atoms.map((a) => a.symbol)).toEqual(['OH', 'C', 'C'])
    expect(m.bonds).toEqual([[0, 1, 1], [1, 2, 1]])
  })
  it('does not draw what it does not know', () => {
    expect(moleculeFrom(null, 'X')).toBeNull()
    expect(moleculeFrom({ ...ethanol, atoms: { aid: [1, 2], element: [6, 118] } }, 'X')).toBeNull()
    expect(elementShares([6, 118])).toEqual([])
  })
  it('works out the shares by weight', () => {
    expect(elementShares([8, 1, 1])).toEqual([{ name: 'Oxygen', share: 88.8 }, { name: 'Hydrogen', share: 11.2 }])
  })
  const label = (signal: string | null, ...statements: string[]) => {
    const said = (Name: string, all: string[]) => ({ Name, Value: { StringWithMarkup: all.map((String) => ({ String })) } })
    return { Record: { Section: [{ TOCHeading: 'Safety', Section: [{ TOCHeading: 'GHS Classification', Information: [...(signal ? [said('Signal', [signal])] : []), said('GHS Hazard Statements', statements)] }] }] } }
  }
  it('reads the hazard label and leaves out what few report', () => {
    const h = ghsHazard(label('Warning', 'H302 (95.6%): Harmful if swallowed [Warning Acute toxicity, oral]', 'H315 (20.6%): Causes skin irritation [Warning]'))!
    expect(h.value).toMatchObject({ at: 1, note: 'Harmful if swallowed.' })
    expect(ghsHazard(label('Danger', 'H225: Highly flammable liquid and vapour [Danger Flammable liquids]'))!.value).toMatchObject({ at: 2, note: 'Highly flammable liquid and vapour.' })
  })
  it('never turns missing information into "safe"', () => {
    expect(ghsHazard(label(null))).toBeNull()
    expect(ghsHazard(null)).toBeNull()
  })
})

describe('dates', () => {
  it('are read from sentences, once each', () => {
    expect(momentsFrom('Built from 1887 to 1889 by a company. It has 1665 steps. In 1925 (not 1926) it was lit. The 1960s were quiet.').map((m) => m.year)).toEqual([1887, 1665, 1925])
  })
  it('of an introduction leave the definition to "What it is"', () => {
    const extract = 'The M3 is a camera, introduced in 1954. It was sold until 1966. One sold for a record in 2019.'
    const [fact] = introMoments({ title: 'M3', url: 'https://example.org', extract })
    expect(fact.value).toMatchObject({ moments: [{ year: 1966 }, { year: 2019 }] })
  })
  it('from the future or from a price are no dates', () => {
    expect(momentsFrom('It will open in 2099. It cost $1500.', undefined, 2026)).toEqual([])
  })
  it('are thinned out where they crowd, and never at the ends', () => {
    const years = [1800, 1899, 1900, 1901, 2000].map((year) => ({ year, text: '' }))
    expect(thinned(years, 4).map((m) => m.year)).toEqual([1800, 1899, 1901, 2000])
  })
  it('from Wikidata leave out what is only known by decade', () => {
    const at = (time: string, precision: number) => [{ mainsnak: { datavalue: { value: { time, precision } } } }]
    const claims = { P571: at('+1887-01-28T00:00:00Z', 11), P1619: at('+1889-03-31T00:00:00Z', 11), P576: at('+1950-00-00T00:00:00Z', 8) }
    expect(momentsIn(claims, { name: 'Wikidata' }).map((m) => [m.year, m.text])).toEqual([[1887, 'Created'], [1889, 'Opened']])
  })
  it('stay in order beside each other, inside the page', () => {
    const xs = along([100, 110, 900], 200, 40, 1000)
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(200)
    expect(xs[2] + 200).toBeLessThanOrEqual(1000)
  })
})

describe('measures', () => {
  it('arrive in metric units, and money is never converted', () => {
    expect(normalise(10, 'lb')).toEqual({ amount: 4.54, unit: 'kg' })
    expect(normalise(20, '€')).toEqual({ amount: 20, unit: 'EUR' })
    expect(normalise(3, 'parsec')).toEqual({ amount: 3, unit: 'parsec' })
    expect(toFact({ topic: 'weight', form: 'range', low: 10, high: 20, unit: 'lbs', confidence: 0.8 })?.value).toEqual({ shape: 'range', low: 4.54, high: 9.07, unit: 'kg' })
  })
  it('are held against something familiar', () => {
    expect(asHeavyAs(1)).toBe('About as heavy as a litre of water.')
    expect(asHeavyAs(0.58)).toBe('About as heavy as 3 phones.')
    expect(asHeavyAs(0.0001)).toBeNull()
  })
  it('of old prices count for less, and of others do not age', () => {
    const now = Date.parse('2026-12-30')
    expect(freshnessOf({ topic: 'price', asOf: '2025-12-30' }, now)).toBeCloseTo(0.5, 2)
    expect(freshnessOf({ topic: 'since', asOf: '1990-01-01' }, now)).toBe(1)
  })
})

describe('nutrition', () => {
  it('uses the limits for drinks for drinks', () => {
    expect(nutrientBars({ sugars_100g: 10.6 }, false)[0]).toMatchObject({ low: 5, high: 22.5 })
    expect(nutrientBars({ sugars_100g: 10.6 }, true)[0]).toMatchObject({ low: 2.5, high: 11.25 })
  })
  it('leaves out what is impossible or missing', () => {
    expect(nutrientBars({ fat_100g: 400, salt_100g: -1 }, false)).toEqual([])
  })
})

it('removes brackets that lost their contents', () => {
  expect(tidy('Aspirin () is a medicine.')).toBe('Aspirin is a medicine.')
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copyOf, BUILT_IN } from '../src/intel/archetypes.ts'
import { DEFAULT_SETUP, readSetup } from '../src/intel/setup.ts'
import { changesBetween, keepBench, newExperiment, openBench, unpack } from '../src/sandbox/draft.ts'

const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  vi.resetModules()
})
const fresh = async () => (await import('../src/intel/setup.ts')).production
const mine = { ...copyOf(BUILT_IN[0]), name: 'Mine' }
const draft = { ...DEFAULT_SETUP, archetypes: [mine], formula: { ...DEFAULT_SETUP.formula, gate: 0.3 } }

describe('the sandbox and the app', () => {
  it('share nothing until something is promoted', async () => {
    const production = await fresh()
    keepBench({ draft, experiments: [newExperiment('One', draft)] })
    expect([...kept.keys()]).toEqual(['void.sandbox'])
    expect(production.get()).toEqual(DEFAULT_SETUP)
    expect((await fresh()).get()).toEqual(DEFAULT_SETUP)
  })
  it('agree after promoting, and the old setup can come back', async () => {
    const production = await fresh()
    const heard = vi.fn()
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
    production.subscribe(heard)
    expect(production.promote(draft)).toBe(true)
    expect(heard).toHaveBeenCalledOnce()
    expect(production.get()).toEqual(readSetup(draft))
    expect(production.before()).toEqual(DEFAULT_SETUP)
  })
  it('changing a draft afterwards does not reach back', async () => {
    const production = await fresh()
    const own = structuredClone(draft)
    production.promote(own)
    own.archetypes[0].name = 'Changed'
    own.formula.gate = 1
    expect(production.get().archetypes[0].name).toBe('Mine')
    expect(production.get().formula.gate).toBe(0.3)
  })
  it('start from what the app uses, and survive broken storage', () => {
    expect(openBench(draft).draft).toEqual(draft)
    kept.set('void.sandbox', '{"draft":{"formula":3,"archetypes":[null,{"name":"x"}],"start":"gone"},"experiments":7}')
    expect(openBench(draft)).toEqual({ draft: DEFAULT_SETUP, experiments: [] })
  })
})

describe('files', () => {
  it('bring an archetype in without replacing one', () => {
    const result = unpack(JSON.stringify({ void: 'archetype', archetype: mine }), draft)
    if ('problem' in result) throw new Error(result.problem)
    expect(result.draft.archetypes.map((a) => a.name)).toEqual(['Mine', 'Mine'])
    expect(new Set(result.draft.archetypes.map((a) => a.id)).size).toBe(2)
  })
  it('say what is wrong with them', () => {
    for (const bad of ['', '{', '{}', '[]', 'null', '{"void":"archetype"}']) expect(unpack(bad, draft)).toHaveProperty('problem')
  })
  it('of a formula leave the archetypes alone', () => {
    expect(unpack(JSON.stringify({ void: 'formula', formula: DEFAULT_SETUP.formula }), draft)).toMatchObject({ draft: { archetypes: [{ name: 'Mine' }], formula: { gate: 0.8 } } })
  })
})

it('names every change before it is made', () => {
  expect(changesBetween(DEFAULT_SETUP, draft)).toEqual(['The formula changes.', '“Mine” is added.'])
  expect(changesBetween(draft, DEFAULT_SETUP)).toEqual(['The formula goes back to the default.', '“Mine” is removed.'])
  expect(changesBetween(draft, draft)).toEqual([])
})

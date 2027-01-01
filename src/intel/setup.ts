import { type Archetype, BUILT_IN, readArchetype } from './archetypes.ts'
import { DEFAULT_FORMULA, type Formula, readFormula } from './score.ts'

/** Everything that decides what V.O.I.D shows, apart from the facts themselves. */
export interface Setup {
  formula: Formula
  /** The viewer's own, beside the five that come with the app. */
  archetypes: Archetype[]
  /** The archetype to start with. Null starts with the one used last. */
  start: string | null
}

export const DEFAULT_SETUP: Setup = { formula: DEFAULT_FORMULA, archetypes: [], start: null }

/** More than this do not fit in the bar. */
export const MOST_IN_BAR = 8
export const MOST_OWN = MOST_IN_BAR - BUILT_IN.length

export const allOf = (setup: Setup) => [...BUILT_IN, ...setup.archetypes]
export const archetypeIn = (setup: Setup, id: string | null) => allOf(setup).find((a) => a.id === id) ?? BUILT_IN[0]

/** Reads a setup from a file or from storage. Never trusts what it finds. */
export function readSetup(x: unknown): Setup {
  const raw = (x && typeof x === 'object' ? x : {}) as Partial<Setup>
  const archetypes = (Array.isArray(raw.archetypes) ? raw.archetypes : []).flatMap((a) => readArchetype(a) ?? [])
  const unique = archetypes.filter((a, i) => archetypes.findIndex((b) => b.id === a.id) === i)
  const start = typeof raw.start === 'string' && [...BUILT_IN, ...unique].some((a) => a.id === raw.start) ? raw.start : null
  return { formula: readFormula(raw.formula), archetypes: unique, start }
}

export const sameSetup = (a: Setup, b: Setup) => JSON.stringify(a) === JSON.stringify(b)

export function load(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
/** False when the browser has no room or forbids storage. */
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

const KEY = 'void.setup'
const BEFORE = 'void.setup.before'

/** What the app itself uses. `promote` is the only way to change it, and nothing but an explicit click calls that. */
class Production {
  #setup: Setup | null = null
  #listeners = new Set<() => void>()

  get = (): Setup => (this.#setup ??= readSetup(load(KEY)))
  subscribe = (run: () => void) => {
    // Promoting in one tab changes the app in another.
    const heard = (e: StorageEvent) => e.key === KEY && this.#changed(null)
    this.#listeners.add(run)
    window.addEventListener('storage', heard)
    return () => {
      this.#listeners.delete(run)
      window.removeEventListener('storage', heard)
    }
  }
  #changed(setup: Setup | null) {
    this.#setup = setup
    this.#listeners.forEach((run) => run())
  }

  promote(setup: Setup) {
    const next = readSetup(setup)
    if (!save(BEFORE, this.get()) || !save(KEY, next)) return false
    this.#changed(next)
    return true
  }
  /** What was in use before the last promotion, if there was one. */
  before = (): Setup | null => {
    const kept = load(BEFORE)
    return kept ? readSetup(kept) : null
  }
}

export const production = new Production()

import { type Archetype, readArchetype } from '../intel/archetypes.ts'
import { DEFAULT_SETUP, load, readSetup, save, type Setup } from '../intel/setup.ts'

/** A setup kept under a name. */
export interface Experiment { id: string; name: string; made: string; setup: Setup }

/** Everything here belongs to the sandbox. The app reads none of it. */
export interface Bench { draft: Setup; experiments: Experiment[] }

const KEY = 'void.sandbox'

/** The first visit starts from what the app uses now. */
export function openBench(current: Setup): Bench {
  const raw = load(KEY) as Partial<Bench> | null
  if (!raw?.draft) return { draft: current, experiments: [] }
  const experiments = (Array.isArray(raw.experiments) ? raw.experiments : []).flatMap((e): Experiment[] =>
    e && typeof e.name === 'string' ? [{ id: String(e.id), name: e.name.slice(0, 40), made: String(e.made ?? ''), setup: readSetup(e.setup) }] : [])
  return { draft: readSetup(raw.draft), experiments }
}
export const keepBench = (bench: Bench) => save(KEY, bench)

export const newExperiment = (name: string, setup: Setup): Experiment => ({ id: Math.random().toString(36).slice(2, 10), name: name.trim().slice(0, 40) || 'Experiment', made: new Date().toISOString().slice(0, 10), setup: structuredClone(setup) })

/** What a file can hold. The kind is written inside, so that a file always lands in the right place. */
export type Parcel = { void: 'archetype'; archetype: Archetype } | { void: 'formula'; formula: Setup['formula'] } | { void: 'setup'; setup: Setup }

/** The draft with the contents of a file in it, or why that is not possible. */
export function unpack(json: string, draft: Setup): { draft: Setup; said: string; select?: string } | { problem: string } {
  let raw: any
  try {
    raw = JSON.parse(json)
  } catch {
    return { problem: 'This file is not valid JSON.' }
  }
  // Files saved before the app was renamed say `voi`.
  const kind = raw?.void ?? raw?.voi
  if (kind === 'archetype') {
    const archetype = readArchetype(raw.archetype)
    if (!archetype) return { problem: 'This file does not hold a complete archetype.' }
    // Never replaces one that is already here.
    if (draft.archetypes.some((a) => a.id === archetype.id)) archetype.id = `own-${Math.random().toString(36).slice(2, 10)}`
    return { draft: { ...draft, archetypes: [...draft.archetypes, archetype] }, said: `Imported “${archetype.name}”.`, select: archetype.id }
  }
  if (kind === 'formula') return { draft: { ...draft, formula: readSetup({ formula: raw.formula }).formula }, said: 'Imported the formula.' }
  if (kind === 'setup') return { draft: readSetup(raw.setup), said: 'Imported the whole setup.' }
  return { problem: 'This file was not made by the V.O.I.D Sandbox.' }
}

export function download(name: string, content: unknown) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' }))
  a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'void'}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** What promoting would change, in words, so that nobody confirms something they did not mean. */
export function changesBetween(from: Setup, to: Setup): string[] {
  const out: string[] = []
  if (JSON.stringify(from.formula) !== JSON.stringify(to.formula)) out.push(JSON.stringify(to.formula) === JSON.stringify(DEFAULT_SETUP.formula) ? 'The formula goes back to the default.' : 'The formula changes.')
  for (const a of to.archetypes) {
    const old = from.archetypes.find((b) => b.id === a.id)
    if (!old) out.push(`“${a.name}” is added.`)
    else if (JSON.stringify(old) !== JSON.stringify(a)) out.push(`“${a.name}” changes.`)
  }
  for (const a of from.archetypes) if (!to.archetypes.some((b) => b.id === a.id)) out.push(`“${a.name}” is removed.`)
  if (from.start !== to.start) out.push('The archetype to start with changes.')
  return out
}

import { type Depth, DEPTHS, type ModeId, MODE_IDS, MODES, UNMENTIONED } from '../../shared/modes.ts'
import { type Interest, INTEREST_IDS, SEMANTIC_TYPES, type SemanticType } from '../../shared/semantics.ts'
import { TOPICS } from '../../shared/topics.ts'
import { WIDGET_IDS, type WidgetId } from './widgets.ts'

export type Room = 'small' | 'normal' | 'large'

export interface WidgetWish {
  /** -1 pushes it down, 1 pulls it up. */
  prefer?: number
  off?: boolean
  /** Least evidence this widget needs, 0 to 1. */
  evidence?: number
  room?: Room
}

/**
 * What somebody wants to know, as numbers. The five modes are archetypes that come with the app, and
 * others can be made from them or from nothing. It only ranks what is known, so changing it never asks for anything.
 */
export interface Archetype {
  id: string
  name: string
  /** One word for what it is for, under the name in the bar. */
  aim: string
  description: string
  /** The mode it was made from. Its fine weights per topic still count, scaled by the preferences below. */
  base?: ModeId
  /** How much each meaning matters, 0 to 1. */
  types: Record<SemanticType, number>
  /** What kind of knowledge is wanted, 0 to 1. One half changes nothing. */
  interests: Record<Interest, number>
  widgets: Partial<Record<WidgetId, WidgetWish>>
  depth: Depth
  /** Least evidence for anything to be shown, 0 to 1. Above `ESTIMATES_END`, estimates by the AI disappear. */
  evidence: number
  /** -1 prefers words, 1 prefers pictures and diagrams. */
  visual: number
}

/** What a mode thinks of each meaning, read from its weights per topic. */
const profileOf = (mode: ModeId) => Object.fromEntries(SEMANTIC_TYPES.map((type) => {
  const own = Object.keys(TOPICS).filter((t) => TOPICS[t].type === type).map((t) => MODES[mode].weights[t] ?? 0)
  return [type, Math.max(UNMENTIONED, ...own)]
})) as Record<SemanticType, number>
const PROFILES = Object.fromEntries(MODE_IDS.map((m) => [m, profileOf(m)])) as Record<ModeId, Record<SemanticType, number>>

const even = <K extends string>(keys: K[], value: number) => Object.fromEntries(keys.map((k) => [k, value])) as Record<K, number>

export const BUILT_IN: Archetype[] = MODE_IDS.map((id) => ({
  id, name: MODES[id].label, aim: MODES[id].aim, description: MODES[id].question, base: id,
  types: { ...PROFILES[id] }, interests: even(INTEREST_IDS, 0.5), widgets: {}, depth: MODES[id].depth, evidence: 0, visual: 0,
}))
export const isBuiltIn = (id: string) => BUILT_IN.some((a) => a.id === id)

const newId = () => `own-${Math.random().toString(36).slice(2, 10)}`

/** Nothing decided yet: everything matters the same. */
export const blankArchetype = (): Archetype => ({
  id: newId(), name: 'New archetype', aim: 'Mine', description: '', types: even(SEMANTIC_TYPES, 0.5), interests: even(INTEREST_IDS, 0.5), widgets: {}, depth: 'balanced', evidence: 0, visual: 0,
})
export const copyOf = (a: Archetype): Archetype => ({ ...structuredClone(a), id: newId(), name: `${a.name} copy`.slice(0, 24) })

/** Two sets of needs in one. Where they disagree the stronger wish wins, because dropping it would betray somebody. */
export function blend(a: Archetype, b: Archetype): Archetype {
  const most = <K extends string>(x: Record<K, number>, y: Record<K, number>) => Object.fromEntries((Object.keys(x) as K[]).map((k) => [k, Math.max(x[k], y[k])])) as Record<K, number>
  const widgets: Archetype['widgets'] = {}
  for (const id of WIDGET_IDS) {
    const [p, q] = [a.widgets[id], b.widgets[id]]
    if (p || q) widgets[id] = { ...p, ...q, prefer: Math.max(p?.prefer ?? 0, q?.prefer ?? 0), off: !!p?.off && !!q?.off, evidence: Math.max(p?.evidence ?? 0, q?.evidence ?? 0) || undefined }
  }
  const depths = Object.keys(DEPTHS) as Depth[]
  return {
    id: newId(), name: `${a.name} + ${b.name}`.slice(0, 24), aim: a.aim, description: `${a.name} and ${b.name} together.`,
    types: most(a.types, b.types), interests: most(a.interests, b.interests), widgets,
    depth: depths[Math.max(depths.indexOf(a.depth), depths.indexOf(b.depth))], evidence: Math.max(a.evidence, b.evidence), visual: (a.visual + b.visual) / 2,
  }
}

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v))

/** How much a topic matters to somebody, 0 to 1. */
export function relevance(a: Archetype, topic: string): number {
  const fine = a.base && (MODES[a.base].weights[topic] ?? UNMENTIONED)
  if (isBuiltIn(a.id) && fine !== undefined) return fine
  const about = TOPICS[topic]
  const wanted = a.types[about?.type ?? 'insight'] ?? 0.5
  // The main reason to know something counts fully, the others a little less.
  const lean = 0.7 + 0.6 * Math.max(...(about?.about ?? []).map((i, at) => a.interests[i] * (at ? 0.85 : 1)), 0)
  const start = fine === undefined ? wanted : fine * (wanted / PROFILES[a.base!][about?.type ?? 'insight'])
  return clamp(start * lean)
}

/** The mode that comes closest. The server only knows modes, and uses one to decide what to ask first. */
export function nearestMode(a: Archetype): ModeId {
  if (a.base) return a.base
  const alike = (m: ModeId) => {
    const [x, y] = [SEMANTIC_TYPES.map((t) => a.types[t] - 0.4), SEMANTIC_TYPES.map((t) => PROFILES[m][t] - 0.4)]
    const size = (v: number[]) => Math.hypot(...v) || 1
    return x.reduce((sum, v, i) => sum + v * y[i], 0) / size(x) / size(y)
  }
  return [...MODE_IDS].sort((p, q) => alike(q) - alike(p))[0]
}

const record = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})
const number = (x: unknown, fallback: number, low = 0, high = 1) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, low, high) : fallback)
const text = (x: unknown, fallback: string, most: number) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, most) : fallback)

/** Reads an archetype from a file or from storage. Anything missing or out of range gets a neutral value; null when it is not one. */
export function readArchetype(x: unknown): Archetype | null {
  const raw = record(x)
  if (typeof raw.name !== 'string' || !raw.types) return null
  const [types, interests, widgets] = [record(raw.types), record(raw.interests), record(raw.widgets)]
  const own: Archetype['widgets'] = {}
  for (const id of WIDGET_IDS) {
    if (!widgets[id]) continue
    const w = record(widgets[id])
    const wish: WidgetWish = {
      prefer: number(w.prefer, 0, -1, 1) || undefined, off: w.off === true || undefined, evidence: number(w.evidence, 0) || undefined,
      room: w.room === 'small' || w.room === 'large' ? w.room : undefined,
    }
    if (Object.values(wish).some((v) => v !== undefined)) own[id] = wish
  }
  const id = text(raw.id, newId(), 40)
  return {
    id: isBuiltIn(id) ? newId() : id, name: text(raw.name, 'Archetype', 24), aim: text(raw.aim, 'Mine', 14), description: text(raw.description, '', 200),
    base: MODE_IDS.find((m) => m === raw.base),
    types: Object.fromEntries(SEMANTIC_TYPES.map((t) => [t, number(types[t], 0.5)])) as Archetype['types'],
    interests: Object.fromEntries(INTEREST_IDS.map((i) => [i, number(interests[i], 0.5)])) as Archetype['interests'],
    widgets: own, depth: raw.depth === 'quick' || raw.depth === 'deep' ? raw.depth : 'balanced', evidence: number(raw.evidence, 0), visual: number(raw.visual, 0, -1, 1),
  }
}

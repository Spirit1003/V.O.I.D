import { CATEGORIES, DEFAULT_WEIGHT, TOPICS } from '../../shared/topics.ts'
import { freshnessOf, reliabilityOf } from '../../shared/sources.ts'
import type { CategoryId, Fact } from '../../shared/types.ts'
import { type Archetype, relevance } from './archetypes.ts'
import { lengthOf } from './reading.ts'
import { WIDGET_IDS, WIDGETS, type WidgetId } from './widgets.ts'

/** The parts of a score, each 0 to 1. */
export const SIGNALS = {
  M: { label: 'Relevance to the archetype', hint: 'How much this viewer cares about the topic' },
  O: { label: 'Fit with the object', hint: 'How well the topic suits this sort of thing' },
  E: { label: 'Evidence', hint: 'How reliable the source is, and how surely the record belongs to the object' },
  I: { label: 'Interaction', hint: 'How much there is to do with it' },
  F: { label: 'Freshness', hint: 'Whether the data can be out of date' },
  P: { label: 'Personal preference', hint: 'Widgets the archetype pulls up or pushes down' },
} as const
export type SignalId = keyof typeof SIGNALS
export const SIGNAL_IDS = Object.keys(SIGNALS) as SignalId[]
export type Weights = Record<SignalId, number>

export const PENALTIES = {
  space: { label: 'Screen space', hint: 'Taken off for large widgets' },
  repeat: { label: 'Repetition', hint: 'Taken off when a text says what another one already shows' },
  cost: { label: 'Cost', hint: 'Taken off for what is expensive to fetch or draw' },
  slow: { label: 'Slow media', hint: 'Taken off for what has to load before it is useful' },
  reading: { label: 'Reading', hint: 'Taken off for a text that takes long to read' },
  doubt: { label: 'Doubt', hint: 'Taken off when it may not belong to the object' },
} as const
export type PenaltyId = keyof typeof PENALTIES
export const PENALTY_IDS = Object.keys(PENALTIES) as PenaltyId[]

export interface Formula {
  /** They need not add up to 1: they are divided by their sum. */
  weights: Weights
  /**
   * How far a low relevance holds a widget back, whatever else speaks for it. At 0 the score is a plain weighted sum,
   * and a well-sourced fact nobody asked for can beat the one the archetype is about. At 1 nothing makes up for it.
   */
  gate: number
  penalties: Record<PenaltyId, number>
  /** Other weights for single widgets. What is left out comes from above. */
  widgets: Partial<Record<WidgetId, Partial<Weights>>>
}

export const DEFAULT_FORMULA: Formula = {
  weights: { M: 0.25, O: 0.2, E: 0.2, I: 0.15, F: 0.1, P: 0.1 },
  gate: 0.8,
  penalties: { space: 0.04, repeat: 0.5, cost: 0.02, slow: 0.02, reading: 0.12, doubt: 0.15 },
  widgets: {},
}

export interface Score {
  total: number
  signals: Weights
  penalties: Record<PenaltyId, number>
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** Below this, a match between the record and the object is shaky. */
const SURE = 0.7

export function signalsOf(fact: Fact, covers: string[], widget: WidgetId, category: CategoryId, archetype: Archetype): Weights {
  const topics = [fact.topic, ...covers]
  const suits = topics.map((t) => CATEGORIES[category].weights[t] ?? (t === fact.topic && covers.length ? 0 : DEFAULT_WEIGHT))
  const { visual } = WIDGETS[widget]
  return {
    M: Math.max(...topics.map((t) => relevance(archetype, t))),
    O: Math.max(...suits),
    E: evidenceOf(fact),
    I: WIDGETS[widget].interaction,
    F: freshnessOf(fact),
    P: clamp(0.5 + 0.5 * (archetype.widgets[widget]?.prefer ?? 0) + 0.25 * archetype.visual * (visual * 2 - 1)),
  }
}

/** The source and the match are different doubts, and both count. */
export const evidenceOf = (fact: Fact) => reliabilityOf(fact) * (0.7 + 0.3 * fact.confidence)

export function scoreOf(fact: Fact, covers: string[], widget: WidgetId, category: CategoryId, archetype: Archetype, formula: Formula): Score {
  const signals = signalsOf(fact, covers, widget, category, archetype)
  const weights = { ...formula.weights, ...formula.widgets[widget] }
  const sum = SIGNAL_IDS.reduce((s, id) => s + weights[id], 0)
  const mean = sum > 0 ? SIGNAL_IDS.reduce((s, id) => s + weights[id] * signals[id], 0) / sum : 0
  const { space, cost, slow } = WIDGETS[widget]
  const penalties = {
    space: formula.penalties.space * space, repeat: 0, cost: formula.penalties.cost * cost, slow: slow ? formula.penalties.slow : 0,
    reading: formula.penalties.reading * lengthOf(fact),
    doubt: formula.penalties.doubt * Math.max(0, (SURE - fact.confidence) / SURE),
  }
  return { signals, penalties, total: mean * (1 - formula.gate + formula.gate * signals.M) - Object.values(penalties).reduce((a, b) => a + b, 0) }
}

/** What is wrong with a formula, in words. Empty when it can be used. */
export function problemsWith({ weights, gate, penalties, widgets }: Formula): string[] {
  const out: string[] = []
  const bad = (v: unknown) => typeof v !== 'number' || !Number.isFinite(v) || v < 0
  if ([...Object.values(weights), ...Object.values(penalties), gate, ...Object.values(widgets).flatMap((w) => Object.values(w ?? {}))].some(bad)) out.push('Every number has to be 0 or more.')
  if (gate > 1) out.push('The gate cannot be above 1.')
  const sum = (w: Weights) => SIGNAL_IDS.reduce((s, id) => s + (w[id] || 0), 0)
  if (sum(weights) <= 0) out.push('At least one weight has to be above 0, or nothing can be ranked.')
  for (const id of WIDGET_IDS) if (widgets[id] && sum({ ...weights, ...widgets[id] }) <= 0) out.push(`${WIDGETS[id].label}: at least one weight has to be above 0.`)
  return out
}

/** Reads a formula from a file or from storage, falling back to the default number by number. */
export function readFormula(x: unknown): Formula {
  const raw = (x && typeof x === 'object' ? x : {}) as Partial<Formula>
  const number = (v: unknown, fallback: number, most = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(most, Math.max(0, v)) : fallback)
  const widgets: Formula['widgets'] = {}
  for (const id of WIDGET_IDS) {
    const own = Object.fromEntries(SIGNAL_IDS.flatMap((s) => (typeof raw.widgets?.[id]?.[s] === 'number' ? [[s, number(raw.widgets[id][s], 0)]] : [])))
    if (Object.keys(own).length) widgets[id] = own
  }
  const formula: Formula = {
    weights: Object.fromEntries(SIGNAL_IDS.map((s) => [s, number(raw.weights?.[s], DEFAULT_FORMULA.weights[s])])) as Weights,
    gate: number(raw.gate, DEFAULT_FORMULA.gate),
    penalties: Object.fromEntries(PENALTY_IDS.map((p) => [p, number(raw.penalties?.[p], DEFAULT_FORMULA.penalties[p])])) as Formula['penalties'],
    widgets,
  }
  return problemsWith(formula).length ? DEFAULT_FORMULA : formula
}

export type Severity = 'serious' | 'moderate' | 'known' | null

/** How much a warning matters. This never depends on an archetype or on a formula. */
export function severityOf({ topic, value }: Fact): Severity {
  if (!TOPICS[topic]?.safety) return null
  if (value.shape !== 'level' || value.tone !== 'status') return 'known'
  const share = value.at / (value.steps.length - 1)
  if (share >= 0.75) return 'serious'
  if (share >= 0.5) return 'moderate'
  // Somebody calm is worth mentioning, but not worth a warning.
  return topic === 'mood' ? null : 'known'
}

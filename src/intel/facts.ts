import type { Fact } from '../../shared/types.ts'
import { comparable } from '../../shared/units.ts'
import { inline, metres } from '../ui/format.ts'

const better = (a: Fact, b: Fact) => (!!a.source !== !!b.source ? !!a.source : a.confidence > b.confidence)

/** The middle of a measure in base units, so that 3 to 14 kg can be held against 6000 g. */
function measureOf({ value }: Fact) {
  if (value.shape === 'size') return { kind: 'length', low: value.metres, high: value.metres }
  if (value.shape === 'quantity') return bounds(value.amount, value.amount, value.unit)
  if (value.shape === 'range') return bounds(value.low, value.high, value.unit)
  return null
}
const bounds = (low: number, high: number, unit: string) => ({ kind: comparable(low, unit).kind, low: comparable(low, unit).amount, high: comparable(high, unit).amount })

const said = ({ value }: Fact) =>
  value.shape === 'size' ? metres(value.metres) : value.shape === 'quantity' ? inline(value.amount, value.unit) : value.shape === 'range' ? `${value.low} to ${inline(value.high, value.unit)}` : ''

/** Two measures of one thing that differ by more than this cannot both be right. */
const APART = 1.35

/** What the other one says, when the two clearly contradict each other. Small differences are rounding. */
export function disagreement(kept: Fact, other: Fact): string | null {
  const by = other.source?.name ?? 'The AI'
  if (kept.value.shape === 'level' && other.value.shape === 'level' && kept.value.tone === 'status') {
    // A risk that somebody rates higher has to be known, whichever one is shown.
    const [a, b] = [kept.value, other.value].map((v) => v.at / (v.steps.length - 1))
    return b - a >= 0.25 ? `${by} rates it higher: ${other.value.steps[other.value.at].toLowerCase()}.` : null
  }
  const [a, b] = [measureOf(kept), measureOf(other)]
  if (!a || !b || a.kind !== b.kind || a.low <= 0 || b.low <= 0) return null
  // Years are points in time, not amounts.
  if (a.kind === 'year') return Math.abs(a.low - b.low) > 2 ? `${by} says ${said(other)}.` : null
  return a.low > b.high * APART || b.low > a.high * APART ? `${by} says ${said(other)}.` : null
}

/** One fact per topic. A sourced fact always replaces an estimate, and a clear contradiction is kept as a remark. */
export function mergeFacts(facts: Fact[]): Fact[] {
  const byTopic = new Map<string, Fact>()
  for (const fact of facts) {
    const have = byTopic.get(fact.topic)
    if (!have) {
      byTopic.set(fact.topic, fact)
      continue
    }
    // Two sources with dates do not compete. Each year is told by whoever says more about it.
    if (have.value.shape === 'timeline' && fact.value.shape === 'timeline') {
      const years = new Map(have.value.moments.map((m) => [m.year, m]))
      for (const m of fact.value.moments) if ((years.get(m.year)?.text.length ?? 0) < m.text.length) years.set(m.year, m)
      byTopic.set(fact.topic, { ...have, value: { shape: 'timeline', moments: [...years.values()].sort((a, b) => a.year - b.year) } })
      continue
    }
    const [kept, other] = better(fact, have) ? [fact, have] : [have, fact]
    const disputed = [...new Set([have.disputed, disagreement(kept, other)].filter(Boolean))].join(' ')
    byTopic.set(fact.topic, disputed && disputed !== kept.disputed ? { ...kept, disputed } : kept)
  }
  // An ingredients list says everything "made of" would.
  if (byTopic.has('ingredients')) byTopic.delete('materials')
  return [...byTopic.values()]
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
export const textOf = ({ value }: Fact) => (value.shape === 'text' ? value.text : '')

/** How much of the shorter text is already in the longer one, 0 to 1. */
export function sameWords(a: string, b: string) {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.size - q.size)
  return x.size < 4 ? 0 : [...x].filter((w) => y.has(w)).length / x.size
}

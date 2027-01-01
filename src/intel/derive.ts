import type { Fact, Moment, Relation } from '../../shared/types.ts'
import { momentsFrom, thinned } from '../../shared/moments.ts'
import { TOPICS, topicLabel } from '../../shared/topics.ts'

/** A fact put together from others. It says more than they do apart, and takes their place when it is shown. */
export interface Composed { fact: Fact; covers: string[] }

const about = (facts: Fact[]) => {
  const sources = facts.map((f) => f.source)
  return {
    // Only as good as its weakest part: one estimate makes the whole an estimate.
    source: sources.every(Boolean) ? sources[0] : undefined,
    confidence: facts.reduce((sum, f) => sum + f.confidence, 0) / facts.length,
    retrieved: facts.map((f) => f.retrieved).filter(Boolean).sort()[0],
  }
}

/** Texts that tell what happened. Rules and specifications have numbers that only look like years. */
const TELLING = ['history', 'surprise', 'culture', 'origin', 'influences', 'technique', 'collecting', 'summary']

/** A text that names one year belongs to it as a whole. With more, each sentence goes to its own. */
export function momentsIn(fact: Fact): Moment[] {
  if (fact.value.shape !== 'text') return []
  const { text } = fact.value
  const found = momentsFrom(text, fact.source)
  return found.length === 1 ? [{ ...found[0], text }] : found
}

/** What can be taken in side by side. */
const MOST = 4

/** A sentence says more than "Created", and a sourced one can be checked. */
const worth = ({ text, source }: Moment) => (text.split(' ').length < 4 ? 0 : source ? 2 : 1)

/** Every dated thing known about it, on one line of time. */
export function timelineOf(facts: Fact[]): Composed | null {
  const given = facts.find((f) => f.value.shape === 'timeline')
  const since = facts.find((f) => f.topic === 'since')
  const years = new Map<number, Moment>()
  const used = new Set<Fact>()
  const add = (fact: Fact, moment: Moment) => {
    const have = years.get(moment.year)
    if (have && worth(have) >= worth(moment)) return
    years.set(moment.year, moment)
    used.add(fact)
  }
  if (given?.value.shape === 'timeline') for (const m of given.value.moments) add(given, m)
  if (since?.value.shape === 'quantity') add(since, { year: since.value.amount, text: since.label.replace(/^Around since$/, 'First made'), source: since.source })
  for (const topic of TELLING) {
    const fact = facts.find((f) => f.topic === topic)
    if (fact) for (const m of momentsIn(fact)) add(fact, m)
  }
  if (years.size < 2) return null
  const moments = thinned([...years.values()], MOST)
  // A text is only covered when all of it is told. The rest of a longer one would be lost.
  const told = (f: Fact) => f.value.shape !== 'text' || moments.some((m) => m.text === (f.value as { text: string }).text)
  return {
    fact: { ...about([...used]), topic: 'timeline', label: topicLabel('timeline'), value: { shape: 'timeline', moments } },
    covers: [...(since ? ['since'] : []), ...[...used].filter((f) => f !== given && f !== since && f.topic !== 'summary' && told(f)).map((f) => f.topic)],
  }
}

/** Small numbers that say little one by one, set side by side. */
export function measuresOf(facts: Fact[]): Composed | null {
  const own = facts.filter((f) => TOPICS[f.topic]?.type === 'measurement' && (f.value.shape === 'quantity' || f.value.shape === 'range')).slice(0, MOST)
  if (own.length < 3) return null
  return {
    fact: { ...about(own), topic: 'measures', label: topicLabel('measures'), value: { shape: 'figures', items: own.map((f) => ({ topic: f.topic, label: f.label, value: f.value as any })) } },
    covers: own.map((f) => f.topic),
  }
}

/** Everybody and everything connected to it, each with how. */
export function networkOf(facts: Fact[]): Composed | null {
  const items: Relation[] = []
  const used: Fact[] = []
  const take = (fact: Fact, found: Relation[]) => {
    const fresh = found.filter(({ name }) => name && !items.some((i) => i.name.toLowerCase() === name.toLowerCase()))
    if (fresh.length || found.length) used.push(fact)
    items.push(...fresh)
  }
  const of = (topic: string) => facts.find((f) => f.topic === topic)
  const [maker, credits, related] = [of('maker'), of('credits'), of('related')]
  if (maker?.value.shape === 'text') take(maker, maker.value.text.split(/,\s+/).filter((n) => n.length < 50).map((name) => ({ name, how: maker.label.toLowerCase() })))
  if (credits?.value.shape === 'list') {
    take(credits, credits.value.items.map(({ name }) => {
      const [, who, role] = /^(.+?)\s*\(([^)]+)\)$/.exec(name) ?? [null, name, 'took part']
      return { name: who!, how: role! }
    }))
  }
  if (related?.value.shape === 'relations') take(related, related.value.items)
  if (items.length < 3) return null
  return {
    fact: { ...about(used), topic: 'network', label: topicLabel('network'), value: { shape: 'relations', items: items.slice(0, 8) } },
    covers: used.map((f) => f.topic),
  }
}

export const compositions = (facts: Fact[]): Composed[] => [timelineOf(facts), measuresOf(facts), networkOf(facts)].filter((c) => !!c)

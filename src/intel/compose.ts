import { DEPTHS } from '../../shared/modes.ts'
import type { CategoryId, Fact } from '../../shared/types.ts'
import { type Archetype, relevance } from './archetypes.ts'
import { type Composed, compositions } from './derive.ts'
import { mergeFacts, sameWords, textOf } from './facts.ts'
import { lengthOf, readingOf } from './reading.ts'
import { DEFAULT_FORMULA, evidenceOf, type Formula, scoreOf, type Score, severityOf } from './score.ts'
import { widgetFor, WIDGET_IDS, WIDGETS, type WidgetId } from './widgets.ts'

export type Scene = 'anatomy' | 'territory' | 'shelf' | 'timeline' | 'studio' | 'listen' | 'plain'
export type Tier = 'lead' | 'support'

/** Scenes in the words of the design: what the page is about. */
export const SCENES: Record<Scene, string> = {
  plain: 'Orbit: the object with facts around it', territory: 'Spatial: the object on its map', timeline: 'Timeline: the object on its line of time',
  shelf: 'Comparison: the object among others', anatomy: 'Technical: labels on the object', studio: 'Studio: the object on its colours', listen: 'Listen: the record beside its songs',
}

export interface Ranked {
  id: string
  fact: Fact
  score: number
  tier: Tier
  widget: WidgetId
}

/** Why something is on the page, or is not. */
export interface Decision {
  id: string
  label: string
  widget: WidgetId
  outcome: 'stage' | 'caution' | Tier | 'rejected' | 'missing'
  score?: Score
  /** The first one is the main reason. */
  reasons: string[]
}

export interface Plan {
  scene: Scene
  /** The fact the scene is built from. It is drawn by the scene, not in a column. */
  stage: Ranked | null
  facts: Ranked[]
  /** Risks worth one line under the name. They take no place from anything else. */
  cautions: Ranked[]
  decisions: Decision[]
}

function sceneFor(fact: Fact): Scene | null {
  const v = fact.value
  if (v.shape === 'parts' && v.parts.length >= 3) return 'anatomy'
  if (v.shape === 'places' || v.shape === 'point') return 'territory'
  if (v.shape === 'peers' && v.peers.length >= 2) return 'shelf'
  if (v.shape === 'palette') return 'studio'
  if (v.shape === 'tracks' && v.tracks.some((t) => t.preview)) return 'listen'
  if (v.shape === 'timeline' && v.moments.length >= 3) return 'timeline'
  return null
}

/** Somebody who barely cares about a map or a shelf should not get a page built around one. */
const STAGE_WORTHY = 0.5
/** Below this a topic belongs to other archetypes, and is one switch away. */
const LISTED = 0.3
/** With less than this to show, as when only one source answered, relevance is not asked for. */
const ENOUGH = 3
/** Texts that share this much say the same thing. */
const REPEATS = 0.6
interface Candidate extends Composed { id: string; widget: WidgetId; why: string; score: Score; relevance: number; repeat: number }

interface Context { category: CategoryId; archetype: Archetype; formula?: Formula; /** The scene on screen, which is not swapped for a near tie. */ previous?: Scene }

/**
 * From everything known to one page: find what can be shown, score it, choose a scene, then take the best
 * until the page is full. Only arithmetic, so it runs again on every new fact and every change of archetype.
 */
export function compose(all: Fact[], { category, archetype, formula = DEFAULT_FORMULA, previous }: Context): Plan {
  const facts = mergeFacts(all)
  const composed = compositions(facts)
  // What a database gave for a topic is already part of the composed fact.
  const plain = facts.filter((f) => !composed.some((c) => c.fact.topic === f.topic)).map((fact): Composed => ({ fact, covers: [] }))
  const decisions: Decision[] = []
  const say = (c: Candidate, outcome: Decision['outcome'], ...reasons: string[]) =>
    decisions.push({ id: c.id, label: c.fact.label, widget: c.widget, outcome, score: c.score, reasons: [...reasons, c.why].filter(Boolean) })

  const candidates = [...composed, ...plain].map(({ fact, covers }): Candidate => {
    const { widget, why } = widgetFor(fact)
    const score = scoreOf(fact, covers, widget, category, archetype, formula)
    return { id: fact.topic, fact, covers, widget, why, score, relevance: Math.max(...[fact.topic, ...covers].map((t) => relevance(archetype, t))), repeat: 0 }
  })

  const allowed = candidates.filter((c) => {
    const [wish, severity] = [archetype.widgets[c.widget], severityOf(c.fact)]
    // Nobody can switch off a warning, also not by accident.
    if (severity) return true
    if (wish?.off) return say(c, 'rejected', `${archetype.name} has this widget switched off.`), false
    const least = Math.max(archetype.evidence, wish?.evidence ?? 0)
    if (evidenceOf(c.fact) < least) return say(c, 'rejected', `Its evidence of ${evidenceOf(c.fact).toFixed(2)} is below the ${least.toFixed(2)} asked for.`), false
    if (c.fact.value.shape === 'relations' && c.fact.value.items.length < 2) return say(c, 'rejected', 'One connection is not a network.'), false
    // A single date is told by "since" and does not make a line.
    if (c.fact.value.shape === 'timeline' && c.fact.value.moments.length < 2) return say(c, 'rejected', WIDGETS.timeline.missing), false
    return true
  })

  let stage: Candidate | null = null
  let top = -Infinity
  for (const c of allowed) {
    const scene = c.relevance >= STAGE_WORTHY ? sceneFor(c.fact) : null
    const pull = c.score.total * (scene && scene === previous ? 1.12 : 1)
    if (scene && pull > top) [stage, top] = [c, pull]
  }

  const shown: Candidate[] = []
  /** Topics on the page already, by the label of what shows them. */
  const told = new Map<string, string>()
  const tell = (c: Candidate) => [c.id, ...c.covers].forEach((t) => told.set(t, c.fact.label))
  if (stage) {
    tell(stage)
    say(stage, 'stage', `The strongest thing ${archetype.name} cares about that a page can be built on.`)
    const { value } = stage.fact
    if (value.shape === 'peers' && value.self !== undefined && value.axis?.topic) told.set(value.axis.topic, stage.fact.label)
  }

  const total = (c: Candidate) => c.score.total - c.repeat * formula.penalties.repeat
  // Warnings are placed, not scored, so that no formula and no archetype can bury one.
  const cautions: Candidate[] = []
  let pool = allowed.filter((c) => {
    if (c === stage) return false
    const severity = severityOf(c.fact)
    if (!severity) return true
    if (severity === 'serious') {
      shown.push(c)
      tell(c)
    } else if (severity === 'moderate' || c.fact.value.shape !== 'level') {
      cautions.push(c)
      say(c, 'caution', 'A risk worth knowing always stands under the name, and takes no place from anything else.')
    } else say(c, 'rejected', 'The risk is so low that there is nothing to do about it.')
    return false
  })
  const serious = shown.length

  // Quick facts and a few short texts. What is watched or heard is not read, so it has a place of its own.
  const { nodes, sentences } = DEPTHS[archetype.depth]
  const shape = stage?.fact.value.shape
  // A scene with words of its own is read too, and a line of time is several sentences.
  const places = nodes - (shape === 'timeline' || shape === 'parts' || shape === 'peers' ? 1 : 0)
  const tales = Math.max(0, sentences - (shape === 'timeline' ? 2 : 0))
  const kind = (c: Candidate) => readingOf(c.fact)
  const count = (of: Candidate[], what: ReturnType<typeof kind>) => of.filter((c) => kind(c) === what).length
  const wanted = pool.filter((c) => c.relevance >= LISTED && !c.covers.length)
  const scarce = count(wanted, 'glance') + Math.min(tales, count(wanted, 'sentence')) + (stage ? 1 : 0) < ENOUGH
  const matters = (c: Candidate) => scarce || c.relevance >= LISTED

  while (pool.length) {
    const c = pool.reduce((a, b) => (total(b) - total(a) || a.id.localeCompare(b.id)) > 0 ? b : a)
    pool = pool.filter((x) => x !== c)
    c.score = { ...c.score, total: total(c), penalties: { ...c.score.penalties, repeat: c.repeat * formula.penalties.repeat } }
    const by = told.get(c.id)
    if (by) { say(c, 'rejected', `Already part of “${by}”.`); continue }
    if (!matters(c)) { say(c, 'rejected', `${archetype.name} barely cares about this (${c.relevance.toFixed(2)}).`); continue }
    if (c.fact.value.shape === 'timeline') { say(c, 'rejected', 'A line of time is a scene or nothing: beside others it is too much to read.'); continue }
    if (c.covers.length) {
      if (c.covers.filter((t) => told.has(t)).length * 2 > c.covers.length) { say(c, 'rejected', 'Most of it is on the page already, fact by fact.'); continue }
      // One number somebody wants is quicker to read than four they do not.
      if (relevance(archetype, c.id) < LISTED && c.covers.filter((t) => relevance(archetype, t) >= STAGE_WORTHY).length * 2 <= c.covers.length) { say(c, 'rejected', `Only a part of it matters to ${archetype.name}.`); continue }
    }
    const parts = shown.filter((s) => c.covers.includes(s.id) && !severityOf(s.fact))
    const read = shown.length - count(shown, 'media') - parts.length
    if (kind(c) === 'media') {
      if (shape === 'tracks' || count(shown, 'media')) { say(c, 'rejected', 'One thing to watch or hear is enough.'); continue }
    } else {
      if (kind(c) === 'sentence' && count(shown, 'sentence') >= tales) { say(c, 'rejected', tales > 0 ? 'Other texts matter more, and these are enough to read.' : 'The line of time is enough to read.'); continue }
      if (read >= places) { say(c, 'rejected', `No room: ${nodes} things to read are enough.`); continue }
      if (c.repeat === 1) { say(c, 'rejected', 'It tells what is on the page already.'); continue }
      if (lengthOf(c.fact) === 1 && count(shown, 'sentence')) { say(c, 'rejected', 'A paragraph is too long to stand beside shorter texts.'); continue }
      const waiting = pool.filter((x) => kind(x) === 'sentence' && x.fact.value.shape !== 'timeline' && matters(x) && !told.has(x.id) && lengthOf(x.fact) < 1).length
      if (kind(c) === 'glance' && read >= places - Math.min(waiting, tales - count(shown, 'sentence'))) { say(c, 'rejected', 'The last places are kept for the texts.'); continue }
    }
    // A whole takes the place of the part that got here before it, so nothing is said twice.
    for (const part of parts) say(part, 'rejected', `Already part of “${c.fact.label}”.`)
    shown.splice(parts.length ? shown.indexOf(parts[0]) : shown.length, 0, c)
    for (const part of parts) shown.splice(shown.indexOf(part), 1)
    tell(c)
    const text = textOf(c.fact)
    // A story about the year that is already there says it twice.
    const { value } = c.fact
    if (value.shape === 'quantity' && c.id === 'since') for (const x of pool) if (textOf(x.fact).includes(String(value.amount))) x.repeat = 1
    if (text) for (const x of pool) if (textOf(x.fact)) x.repeat = Math.max(x.repeat, repeats(text, textOf(x.fact)))
  }

  // Quick facts first, then something to watch or hear, and the texts for those who stay.
  const quick = shown.slice(serious).filter((c) => kind(c) === 'glance')
  const page = [...shown.slice(0, serious), ...quick.slice(0, 1), ...shown.slice(serious).filter((c) => kind(c) === 'media'), ...quick.slice(1), ...shown.slice(serious).filter((c) => kind(c) === 'sentence')]

  const rank = (c: Candidate, tier: Tier): Ranked => ({ id: c.id, fact: c.fact, score: c.score.total, tier, widget: c.widget })
  const ranked = page.map((c, i): Ranked => {
    const tier: Tier = i === 0 ? 'lead' : 'support'
    say(c, tier, severityOf(c.fact) ? 'A serious risk always comes first.'
      : kind(c) === 'media' ? `The best thing to watch or hear for ${archetype.name}.` : kind(c) === 'sentence' ? `One of the texts that matter most to ${archetype.name}.`
      : tier === 'lead' ? `The best quick fact for ${archetype.name}.` : `Among the best quick facts for ${archetype.name}.`)
    return rank(c, tier)
  })
  for (const id of WIDGET_IDS) if (!candidates.some((c) => c.widget === id)) decisions.push({ id: `none:${id}`, label: WIDGETS[id].label, widget: id, outcome: 'missing', reasons: [WIDGETS[id].missing] })
  return {
    scene: (stage && sceneFor(stage.fact)) || 'plain', facts: ranked, cautions: cautions.map((c) => rank(c, 'support')), decisions,
    stage: stage && rank(stage, 'support'),
  }
}

const repeats = (a: string, b: string) => {
  const shared = sameWords(a, b)
  return shared < REPEATS ? 0 : shared
}

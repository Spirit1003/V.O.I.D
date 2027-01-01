import type { ReactNode } from 'react'
import type { Fact } from '../../shared/types.ts'
import { wordsIn } from '../intel/reading.ts'

const NOUNS: Record<string, string> = { danger: 'danger', hazard: 'hazard' }
/** More than this belongs in the detail. */
const WHY = 9

/** The risk in a few words, and what is behind it when that is short too. */
export function cautionOf({ topic, label, value, detail }: Fact): { what: string; why: string } {
  if (value.shape === 'list') return { what: topic === 'allergens' ? 'Contains' : label, why: value.items.map((i) => i.name).join(', ') }
  if (value.shape !== 'level') return { what: label, why: value.shape === 'text' ? value.text : '' }
  const step = value.steps[value.at]
  const why = value.note ?? detail?.split(/(?<=[.!?])\s/)[0] ?? ''
  // The usual scale runs from harmless to deadly. Others, such as hazard labels, have words of their own.
  const what = value.steps[0] === 'Harmless' && NOUNS[topic] ? `${step} ${NOUNS[topic]}` : topic === 'mood' ? step : `${label}: ${step.toLowerCase()}`
  return { what, why: value.note || wordsIn(why) <= WHY ? why : '' }
}

/** Always in view, in every mode, and never in the way. */
export function Caution({ fact, open, children }: { fact: Fact; open: boolean; children: ReactNode }) {
  const { what, why } = cautionOf(fact)
  return (
    <div className="caution" data-fact={fact.topic} tabIndex={0}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d="M12 2 23 21.5H1zM11 9v6h2V9zm0 7.5v2h2v-2z" /></svg>
      <span><b>{what}</b>{!fact.source && <abbr title="Estimated by the AI"> est.</abbr>}{why && <span className="why"> {why}</span>}</span>
      {open && children}
    </div>
  )
}

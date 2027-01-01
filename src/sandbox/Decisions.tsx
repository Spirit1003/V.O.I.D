import { type Decision, type Plan, SCENES } from '../intel/compose.ts'
import { PENALTIES, PENALTY_IDS, SIGNAL_IDS, SIGNALS } from '../intel/score.ts'
import { WIDGETS } from '../intel/widgets.ts'

const GROUPS: { title: string; has: Decision['outcome'][] }[] = [
  { title: 'On the page', has: ['stage', 'lead', 'support'] },
  { title: 'Under the name', has: ['caution'] },
  { title: 'Left out', has: ['rejected'] },
  { title: 'Not possible here', has: ['missing'] },
]
const WORDS: Record<Decision['outcome'], string> = { stage: 'Scene', lead: 'Lead', support: 'Shown', caution: 'Warning', rejected: 'Left out', missing: '' }
const ORDER: Decision['outcome'][] = ['stage', 'lead', 'support', 'caution', 'rejected', 'missing']

/** Why every widget is there, or is not. */
export function Decisions({ plan, moved }: { plan: Plan; moved: string[] }) {
  // The composer ranks, and the outline has the last word about room.
  const seen = plan.decisions.map((d) => (moved.includes(d.id) && d.outcome === 'support' ? { ...d, outcome: 'rejected' as const, reasons: ['Ranked high enough, but there was no room beside the outline.', ...d.reasons.slice(1)] } : d))
  // In the order of the page, where a warning can stand above a higher score.
  const at = (d: Decision) => { const i = plan.facts.findIndex((f) => f.id === d.id); return i < 0 ? 99 : i }
  const all = seen.sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || at(a) - at(b) || (b.score?.total ?? 0) - (a.score?.total ?? 0))
  return (
    <>
      <p className="scene">{SCENES[plan.scene]}</p>
      {GROUPS.map(({ title, has }) => {
        const own = all.filter((d) => has.includes(d.outcome))
        return own.length > 0 && (
          <section key={title}>
            <h3>{title} <span>{own.length}</span></h3>
            {own.map((d) => (
              <details key={d.id} className={`decision ${d.outcome}`} data-decision={d.id}>
                <summary>
                  <strong>{d.label}</strong><em>{WORDS[d.outcome]}</em>
                  <span>{d.reasons[0]}</span>
                  {d.score && <b>{d.score.total.toFixed(2)}</b>}
                </summary>
                <p>Widget: {WIDGETS[d.widget].label}</p>
                {d.reasons.slice(1).map((r) => <p key={r}>{r}</p>)}
                {d.score && (
                  <table>
                    <tbody>
                      {SIGNAL_IDS.map((id) => (
                        <tr key={id}><th scope="row">{id} {SIGNALS[id].label}</th><td><i style={{ width: `${d.score!.signals[id] * 100}%` }} /></td><td>{d.score!.signals[id].toFixed(2)}</td></tr>
                      ))}
                      {PENALTY_IDS.filter((id) => d.score!.penalties[id] >= 0.005).map((id) => (
                        <tr key={id}><th scope="row">{PENALTIES[id].label}</th><td /><td>−{d.score!.penalties[id].toFixed(2)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </details>
            ))}
          </section>
        )
      })}
    </>
  )
}

import type { SourceState } from '../../shared/types.ts'
import { costOf, type Service, servicesOf } from '../intel/apis.ts'
import { SANDBOX } from '../sandbox/enabled.ts'
import { datasetOf, keepFrozen } from '../sandbox/frozen.ts'
import type { Look } from '../session.ts'
import { useState } from 'react'

const WORDS: Record<SourceState, string> = { working: 'asking', ok: '', empty: 'nothing found', partial: 'incomplete', failed: 'failed' }

/** Nothing was found because nothing was asked, as without a key: then the reason says it all. */
const said = ({ state, detail }: Service) =>
  state === 'working' ? WORDS.working : state === 'empty' && detail ? detail : [WORDS[state], detail].filter(Boolean).join(': ')

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const spending = ({ sources, named, finished }: Look) => {
  const { calls, in: read, out } = costOf(sources)
  const cost = calls ? `${calls} AI ${calls === 1 ? 'call' : 'calls'}${read ? `, ${read.toLocaleString('en')} tokens read and ${out.toLocaleString('en')} written` : ''}.` : 'No AI call.'
  return `${cost} Named after ${seconds(named!)}, complete after ${seconds(finished!)}.`
}

/**
 * Every service asked during this look, in real time. Trouble comes first and says why.
 * Looking at the line opens what each one was asked for and how long it took.
 */
export function Apis({ look, open }: { look: Look; open: boolean }) {
  const { sources, recorded, done } = look
  const [kept, setKept] = useState<{ look: Look['identity']; id: string | null } | null>(null)
  const services = servicesOf(sources)
  if (!services.length) return null
  const troubled = services.filter((s) => s.state === 'failed' || s.state === 'partial').length
  /** The same facts, for trying out other archetypes and formulas on them. */
  const freeze = () => {
    const dataset = datasetOf(look)
    setKept({ look: look.identity, id: dataset && keepFrozen(dataset) ? dataset.id : null })
  }
  const mine = kept?.look === look.identity ? kept : null
  return (
    <div className={`apis ${open ? 'open' : ''}`} data-fact="apis" tabIndex={0} role="group" aria-label="Services asked">
      {open && (
        <div className="apis-panel">
          <h3>{recorded ? 'Services, as recorded for this demo' : 'Services asked just now'}</h3>
          <table>
            <tbody>
              {services.map((s) => (
                <tr key={s.name} className={s.state}>
                  <th scope="row">{s.name}</th>
                  <td>{s.gives.join('. ')}</td>
                  <td>{said(s) || 'answered'}</td>
                  <td>{!recorded && s.took !== undefined && seconds(s.took)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!recorded && look.named !== null && look.finished !== null && <p>{spending(look)}</p>}
          {SANDBOX && look.identity && done && (
            <p>
              {/* The button stays: taking away what has the focus would count as looking away, and close the panel. */}
              <button type="button" className="freeze" onClick={() => mine || freeze()}>{mine ? (mine.id ? 'Frozen.' : 'This browser has no room to keep it.') : 'Freeze this look for the sandbox'}</button>
              {mine?.id && <> <a href={`/sandbox?data=${mine.id}`}>Open it in the sandbox</a></>}
            </p>
          )}
          <p>{troubled ? 'What a failed service would have added is missing here. The others are not affected.' : 'Facts link to the service they came from.'}</p>
        </div>
      )}
      <ul>
        {recorded && <li className="empty">Recorded:</li>}
        {services.map((s) => (
          <li key={s.name} className={s.state}>
            {s.name}{said(s) && <span> {said(s)}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

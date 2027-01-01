import { useState } from 'react'
import { DEFAULT_FORMULA, type Formula, PENALTIES, PENALTY_IDS, problemsWith, SIGNAL_IDS, SIGNALS } from '../intel/score.ts'
import { WIDGET_IDS, WIDGETS, type WidgetId } from '../intel/widgets.ts'
import { Dial } from './controls.tsx'

const round = (n: number) => Number(n.toFixed(3))

export function FormulaPanel({ formula: f, onChange, onExport }: { formula: Formula; onChange: (f: Formula) => void; onExport: () => void }) {
  const [single, setSingle] = useState<WidgetId | ''>('')
  const sum = SIGNAL_IDS.reduce((s, id) => s + f.weights[id], 0)
  const problems = problemsWith(f)
  const own = single ? f.widgets[single] : undefined
  const setOwn = (id: WidgetId, weights: Formula['widgets'][WidgetId]) => {
    const { [id]: _, ...rest } = f.widgets
    onChange({ ...f, widgets: weights && Object.keys(weights).length ? { ...rest, [id]: weights } : rest })
  }
  return (
    <>
      <div className="row">
        <button type="button" disabled={sum <= 0 || Math.abs(sum - 1) < 0.001} onClick={() => onChange({ ...f, weights: Object.fromEntries(SIGNAL_IDS.map((id) => [id, round(f.weights[id] / sum)])) as Formula['weights'] })}>Make them add up to 1</button>
        <button type="button" onClick={() => onChange(DEFAULT_FORMULA)}>Default</button>
        <button type="button" onClick={onExport}>Export</button>
      </div>
      <p className="formula">
        S = ({SIGNAL_IDS.map((id) => `${round(f.weights[id])}${id}`).join(' + ')}){Math.abs(sum - 1) < 0.001 ? '' : ` / ${round(sum)}`}
        {f.gate > 0 && ` × (${round(1 - f.gate)} + ${round(f.gate)}M)`} − penalties
      </p>
      {problems.map((p) => <p key={p} className="problem" role="alert">{p}</p>)}

      <h3>Weights</h3>
      {SIGNAL_IDS.map((id) => <Dial key={id} label={`${id}  ${SIGNALS[id].label}`} hint={SIGNALS[id].hint} value={f.weights[id]} onChange={(v) => onChange({ ...f, weights: { ...f.weights, [id]: v } })} />)}
      <Dial label="Gate" hint="How far a low relevance holds a widget back" value={f.gate} onChange={(gate) => onChange({ ...f, gate })} />
      <p className="tip">At 0 the score is a plain sum, and a well-sourced fact nobody asked for can win. At 1 nothing makes up for a low relevance.</p>

      <h3>Penalties</h3>
      {PENALTY_IDS.map((id) => <Dial key={id} label={PENALTIES[id].label} hint={PENALTIES[id].hint} value={f.penalties[id]} onChange={(v) => onChange({ ...f, penalties: { ...f.penalties, [id]: v } })} />)}
      <p className="tip">Warnings are placed by how serious they are. No weight and no penalty moves them.</p>

      <h3>Other weights for one widget</h3>
      <label className="pick">Widget
        <select value={single} onChange={(e) => setSingle(e.target.value as WidgetId | '')}>
          <option value="">Choose one</option>
          {WIDGET_IDS.map((id) => <option key={id} value={id}>{WIDGETS[id].label}{f.widgets[id] ? ' (changed)' : ''}</option>)}
        </select>
      </label>
      {single && (
        <>
          {SIGNAL_IDS.map((id) => <Dial key={id} label={`${id}  ${SIGNALS[id].label}`} value={own?.[id] ?? f.weights[id]} onChange={(v) => setOwn(single, { ...own, [id]: v })} />)}
          <button type="button" className="link" disabled={!own} onClick={() => setOwn(single, undefined)}>Use the common weights again</button>
        </>
      )}
    </>
  )
}

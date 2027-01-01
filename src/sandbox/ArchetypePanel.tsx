import { type Depth, DEPTHS, MODES } from '../../shared/modes.ts'
import { INTEREST_IDS, INTERESTS, SEMANTIC_TYPES, SEMANTICS } from '../../shared/semantics.ts'
import { ESTIMATE } from '../../shared/sources.ts'
import { type Archetype, isBuiltIn, type Room, type WidgetWish } from '../intel/archetypes.ts'
import { WIDGET_IDS, WIDGETS, type WidgetId } from '../intel/widgets.ts'
import { Dial, Radar } from './controls.tsx'

interface Props {
  archetype: Archetype
  other?: Archetype
  start: boolean
  onChange: (a: Archetype) => void
  onCopy: () => void
  onNew: () => void
  onBlend: () => void
  onExport: () => void
  onDelete: () => void
  onStart: () => void
}

export function ArchetypePanel({ archetype: a, other, start, onChange, onCopy, onNew, onBlend, onExport, onDelete, onStart }: Props) {
  const fixed = isBuiltIn(a.id)
  const set = (patch: Partial<Archetype>) => onChange({ ...a, ...patch })
  const wish = (id: WidgetId, patch: WidgetWish) => {
    const next = Object.fromEntries(Object.entries({ ...a.widgets[id], ...patch }).filter(([, v]) => v)) as WidgetWish
    const { [id]: _, ...rest } = a.widgets
    set({ widgets: Object.keys(next).length ? { ...rest, [id]: next } : rest })
  }
  return (
    <>
      <div className="row">
        <button type="button" onClick={onNew}>New</button>
        <button type="button" onClick={onCopy}>Duplicate</button>
        {other && <button type="button" onClick={onBlend}>Blend with {other.name}</button>}
        <button type="button" onClick={onExport}>Export</button>
        {!fixed && <button type="button" onClick={onDelete}>Delete</button>}
      </div>
      {fixed
        ? <p className="tip">{a.name} comes with the app and stays as it is. <button type="button" className="link" onClick={onCopy}>Duplicate it</button> to change it.</p>
        : (
          <div className="names">
            <label>Name<input value={a.name} maxLength={24} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>In one word<input value={a.aim} maxLength={14} onChange={(e) => set({ aim: e.target.value })} /></label>
            <label className="wide">What this viewer wants to know<input value={a.description} maxLength={200} onChange={(e) => set({ description: e.target.value })} /></label>
          </div>
        )}
      <Radar archetype={a} other={other} />
      <label className="check"><input type="checkbox" checked={start} onChange={onStart} />Start the app as {a.name}</label>
      {a.base && !fixed && (
        <label className="check"><input type="checkbox" checked onChange={() => set({ base: undefined })} />Keep the fine weights per topic from {MODES[a.base].label}</label>
      )}

      <h3>What matters</h3>
      {SEMANTIC_TYPES.map((t) => <Dial key={t} label={SEMANTICS[t]} hint={t} value={a.types[t]} disabled={fixed} onChange={(v) => set({ types: { ...a.types, [t]: v } })} />)}

      <h3>Kind of knowledge</h3>
      {INTEREST_IDS.map((i) => <Dial key={i} label={INTERESTS[i]} hint="0.5 changes nothing" value={a.interests[i]} disabled={fixed} onChange={(v) => set({ interests: { ...a.interests, [i]: v } })} />)}

      <h3>How much</h3>
      <label className="pick">Depth
        <select value={a.depth} disabled={fixed} onChange={(e) => set({ depth: e.target.value as Depth })}>{Object.entries(DEPTHS).map(([id, d]) => <option key={id} value={id}>{d.label}</option>)}</select>
      </label>
      <Dial label="Words or pictures" hint="-1 prefers words, 1 prefers pictures and diagrams" min={-1} value={a.visual} disabled={fixed} onChange={(visual) => set({ visual })} />
      <Dial label="Least evidence" hint="Safety information is shown whatever this says" value={a.evidence} disabled={fixed} onChange={(evidence) => set({ evidence })} />
      {a.evidence > ESTIMATE && <p className="tip">Above {ESTIMATE} no estimate by the AI is left, only facts with a source.</p>}

      <h3>Widgets</h3>
      {WIDGET_IDS.map((id) => {
        const w = a.widgets[id] ?? {}
        const safety = id === 'safety'
        return (
          <details key={id} className="wish">
            <summary>{WIDGETS[id].label}<span>{[w.off && 'off', w.prefer && (w.prefer > 0 ? `+${w.prefer.toFixed(2)}` : w.prefer.toFixed(2)), w.room, w.evidence && `evidence ${w.evidence.toFixed(2)}`].filter(Boolean).join(', ')}</span></summary>
            <Dial label="Preference" min={-1} value={w.prefer ?? 0} disabled={fixed} onChange={(prefer) => wish(id, { prefer })} />
            <Dial label="Least evidence" value={w.evidence ?? 0} disabled={fixed} onChange={(evidence) => wish(id, { evidence })} />
            <label className="pick">Width<select value={w.room ?? 'normal'} disabled={fixed} onChange={(e) => wish(id, { room: e.target.value === 'normal' ? undefined : e.target.value as Room })}><option value="small">Small</option><option value="normal">Normal</option><option value="large">Large</option></select></label>
            <label className="check"><input type="checkbox" checked={!w.off} disabled={fixed} onChange={(e) => wish(id, { off: !e.target.checked })} />Show it</label>
            {safety && <p className="tip">Switching this off hides rules, limits and compatibility. Warnings always stay.</p>}
          </details>
        )
      })}
    </>
  )
}

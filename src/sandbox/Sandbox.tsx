import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Fact, VoiEvent } from '../../shared/types.ts'
import { type Archetype, blankArchetype, blend, copyOf, isBuiltIn, nearestMode } from '../intel/archetypes.ts'
import type { Plan } from '../intel/compose.ts'
import { explore } from '../intel/client.ts'
import { DEFAULT_FORMULA, problemsWith } from '../intel/score.ts'
import { allOf, archetypeIn, DEFAULT_SETUP, MOST_OWN, production, sameSetup, type Setup } from '../intel/setup.ts'
import { prepareSegmenter } from '../vision/segmenter.ts'
import type { Subject } from '../vision/subject.ts'
import type { Size } from '../world/mapping.ts'
import { ArchetypePanel } from './ArchetypePanel.tsx'
import { Decisions } from './Decisions.tsx'
import { type Bench, changesBetween, download, keepBench, newExperiment, openBench, unpack } from './draft.ts'
import { FormulaPanel } from './FormulaPanel.tsx'
import { dropFrozen, frozen, keepFrozen, openSample, readDataset } from './frozen.ts'
import { Preview, subjectOf } from './Preview.tsx'
import { type Dataset, SAMPLES } from './samples.ts'
import './sandbox.css'

const SCREENS: Record<string, Size> = { 'Desktop 1440 × 810': { w: 1440, h: 810 }, 'Laptop 1280 × 660': { w: 1280, h: 660 }, 'Large 1920 × 1080': { w: 1920, h: 1080 }, 'Phone 390 × 800': { w: 390, h: 800 } }
/** A page as it stands: what was chosen, and what the layout then had to move. */
interface Page { plan: Plan; moved: string[] }
const TABS = ['Archetype', 'Formula', 'Saved'] as const

/** A place to try things out. It has its own storage, and the app only hears about it through "Use in V.O.I.D". */
export default function Sandbox() {
  const live = useSyncExternalStore(production.subscribe, production.get)
  const [bench, setBench] = useState<Bench>(() => openBench(production.get()))
  const { draft } = bench
  const [tab, setTab] = useState<(typeof TABS)[number]>('Archetype')
  const [first, setFirst] = useState('explorer')
  const [second, setSecond] = useState('')
  const [reading, setReading] = useState<'first' | 'second'>('first')
  const [data, setData] = useState<{ dataset: Dataset; subject: Subject; found: boolean } | null>(null)
  const [own, setOwn] = useState(frozen)
  const [screen, setScreen] = useState(Object.keys(SCREENS)[0])
  const [plans, setPlans] = useState<{ first?: Page; second?: Page }>({})
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [promoting, setPromoting] = useState(false)

  useEffect(() => { if (!keepBench(bench)) setSaid({ text: 'This browser does not keep changes. Export what you want to keep.', bad: true }) }, [bench])
  useEffect(() => {
    document.title = 'V.O.I.D Sandbox'
  }, [])
  const setDraft = useCallback((next: Setup | ((d: Setup) => Setup)) => setBench((b) => ({ ...b, draft: typeof next === 'function' ? next(b.draft) : next })), [])

  const a = archetypeIn(draft, first)
  const b = second ? archetypeIn(draft, second) : undefined
  // A formula that cannot rank anything is shown as wrong, and the page stays as it was.
  const usable = useRef(draft.formula)
  if (!problemsWith(draft.formula).length) usable.current = draft.formula

  const open = useCallback(async (id: string | Dataset) => {
    try {
      const dataset = typeof id === 'string' ? await openSample(id) : id
      // Cutting out needs the model, which takes a moment on the first visit.
      await prepareSegmenter()
      const { subject, found } = await subjectOf(dataset)
      setPlans({})
      setData({ dataset, subject, found })
    } catch (error) {
      setSaid({ text: (error as Error).message, bad: true })
    }
  }, [])
  const wanted = useRef(false)
  useEffect(() => {
    if (wanted.current) return
    wanted.current = true
    void open(new URLSearchParams(location.search).get('data') ?? 'building')
  }, [open])

  const onFirst = useCallback((plan: Plan, moved: string[]) => setPlans((p) => ({ ...p, first: { plan, moved } })), [])
  const onSecond = useCallback((plan: Plan, moved: string[]) => setPlans((p) => ({ ...p, second: { plan, moved } })), [])
  const page = reading === 'second' && b ? plans.second : plans.first

  const change = (next: Archetype) => setDraft((d) => ({ ...d, archetypes: d.archetypes.map((x) => (x.id === next.id ? next : x)) }))
  const add = (next: Archetype) => {
    setDraft((d) => ({ ...d, archetypes: [...d.archetypes, next] }))
    setFirst(next.id)
    setTab('Archetype')
  }

  const pickFile = (use: (text: string) => void) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' })
    input.onchange = () => void input.files?.[0]?.text().then(use)
    input.click()
  }
  const importSetup = () => pickFile((json) => {
    const result = unpack(json, draft)
    if ('problem' in result) return setSaid({ text: result.problem, bad: true })
    setDraft(result.draft)
    if (result.select) setFirst(result.select)
    setSaid({ text: result.said })
  })
  const importData = () => pickFile((json) => {
    let raw: unknown = null
    try { raw = JSON.parse(json) } catch { /* Said below, with every other reason. */ }
    const dataset = readDataset(raw)
    if (!dataset) return setSaid({ text: 'This file does not hold a dataset.', bad: true })
    const mine = { ...dataset, id: `frozen-${Date.now()}`, origin: 'frozen' as const }
    keepFrozen(mine)
    setOwn(frozen())
    void open(mine)
  })

  /** Asks everything once. From then on the answer never changes. */
  const fetchNew = async (name: string) => {
    setBusy(true)
    setSaid({ text: `Asking about “${name}”.` })
    const got: { identity?: Dataset['identity']; facts: Fact[]; views: Dataset['views']; figure: Dataset['figure']; error?: string } = { facts: [], views: [], figure: null }
    const on = (e: VoiEvent) => {
      if (e.t === 'identity') got.identity = e.identity
      if (e.t === 'facts') got.facts.push(...e.facts)
      if (e.t === 'views') got.views.push(...e.views)
      if (e.t === 'figure') got.figure = e.figure
      if (e.t === 'error') got.error = e.message
      if (e.t === 'pictures') for (const { value } of got.facts) if (value.shape === 'peers') for (const p of value.peers) if (!p.image) Object.assign(p, e.pictures[p.name])
    }
    try {
      await explore({ name, mode: nearestMode(a) }, on, AbortSignal.timeout(60_000))
      if (!got.identity || !got.facts.length) throw new Error(got.error ?? `Nothing found for “${name}”.`)
      const sleeve = got.views.find((v) => v.whole)
      const picture = sleeve ?? got.views.find((v) => v.exact)
      const dataset: Dataset = {
        id: `frozen-${Date.now()}`, label: got.identity.name, origin: 'frozen', made: new Date().toISOString().slice(0, 10), identity: got.identity, facts: got.facts, views: got.views, figure: got.figure,
        photo: sleeve?.src ?? got.identity.image ?? picture?.src, whole: !!sleeve || undefined, credit: picture?.credit, creditUrl: picture?.href,
      }
      const kept = keepFrozen(dataset)
      setOwn(frozen())
      await open(dataset)
      setSaid(kept ? { text: `Froze “${dataset.label}” with ${got.facts.length} facts.` } : { text: 'Shown, but this browser has no room to keep it. Export it.', bad: true })
    } catch (error) {
      setSaid({ text: (error as Error).name === 'TimeoutError' ? 'The sources took longer than a minute.' : (error as Error).message, bad: true })
    } finally {
      setBusy(false)
    }
  }

  const everybody = allOf(draft)
  const options = everybody.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)
  const shown = (p?: Page) => (p ? [p.plan.stage?.id, ...p.plan.facts.filter((f) => !p.moved.includes(f.id)).map((f) => f.id)].filter((x) => !!x) : [])
  const [x, y] = [shown(plans.first), shown(plans.second)]
  const changed = !sameSetup(draft, live)

  return (
    <div className="sandbox">
      <header>
        <h1>V.O.I.D Sandbox</h1>
        <label>Look at
          <select value={data?.dataset.id ?? ''} onChange={(e) => void open(e.target.value)}>
            <optgroup label="Samples">{SAMPLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup>
            {own.length > 0 && <optgroup label="Frozen by you">{own.map((d) => <option key={d.id} value={d.id}>{d.label}, {d.made}</option>)}</optgroup>}
          </select>
        </label>
        <label>as<select value={a.id} onChange={(e) => setFirst(e.target.value)}>{options}</select></label>
        <label>next to<select value={second} onChange={(e) => { setSecond(e.target.value); if (!e.target.value) setReading('first') }}><option value="">nobody</option>{options}</select></label>
        <label>on<select value={screen} onChange={(e) => setScreen(e.target.value)}>{Object.keys(SCREENS).map((s) => <option key={s}>{s}</option>)}</select></label>
        <span className="grow" />
        <span className="state">{changed ? 'Not used by the app yet' : 'Same as the app'}</span>
        <button type="button" className="primary" disabled={!changed} onClick={() => setPromoting(true)}>Use in V.O.I.D</button>
        <a href="/">Back to V.O.I.D</a>
      </header>

      <aside className="panel">
        <nav role="tablist">{TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}</nav>
        <div className="scroll">
          {tab === 'Archetype' && (
            <ArchetypePanel archetype={a} other={b && b.id !== a.id ? b : undefined} start={draft.start === a.id} onChange={change} onNew={() => add(blankArchetype())} onCopy={() => add(copyOf(a))}
              onBlend={() => b && add(blend(a, b))} onExport={() => download(a.name, { void: 'archetype', archetype: a })}
              onStart={() => setDraft((d) => ({ ...d, start: d.start === a.id ? null : a.id }))}
              onDelete={() => { setDraft((d) => ({ ...d, archetypes: d.archetypes.filter((q) => q.id !== a.id), start: d.start === a.id ? null : d.start })); setFirst('explorer'); if (second === a.id) setSecond('') }} />
          )}
          {tab === 'Formula' && <FormulaPanel formula={draft.formula} onChange={(formula) => setDraft((d) => ({ ...d, formula }))} onExport={() => download('formula', { void: 'formula', formula: draft.formula })} />}
          {tab === 'Saved' && (
            <Saved bench={bench} live={live} onBench={setBench} onDraft={(next, text) => { setDraft(next); setSaid({ text }) }} onImport={importSetup}
              data={data?.dataset ?? null} busy={busy} onFetch={fetchNew} onImportData={importData}
              onDrop={(id) => { dropFrozen(id); setOwn(frozen()); void open('building') }} />
          )}
        </div>
      </aside>

      <div className="stage-area">
        {data ? (
          <Guard key={data.dataset.id}>
            {[a, b].map((viewer, i) => viewer && (
              <section key={i} className="viewer">
                <h2>{viewer.name}{i === 0 && data.dataset.credit && <a href={data.dataset.creditUrl} target="_blank" rel="noreferrer">{data.dataset.credit}</a>}</h2>
                <Preview dataset={data.dataset} subject={data.subject} archetype={viewer} formula={usable.current} size={SCREENS[screen]} onPlan={i ? onSecond : onFirst} />
              </section>
            ))}
          </Guard>
        ) : <p className="waiting">Preparing the preview</p>}
        <footer>
          {said && <p className={said.bad ? 'problem' : ''} role="status">{said.text}</p>}
          {!said && b && x.length > 0 && y.length > 0 && <p>{a.name} and {b.name} share {x.filter((t) => y.includes(t)).length} of {Math.min(x.length, y.length)} things on the page.</p>}
          {!said && !b && data && <p>{data.dataset.origin === 'recorded' ? 'Recorded' : 'Frozen'} on {data.dataset.made}. Every experiment uses the same {data.dataset.facts.length} facts, and none of them asks for anything.</p>}
        </footer>
      </div>

      <aside className="panel why">
        <nav role="tablist">
          <button type="button" role="tab" aria-selected={reading === 'first' || !b} onClick={() => setReading('first')}>Why, for {a.name}</button>
          {b && <button type="button" role="tab" aria-selected={reading === 'second'} onClick={() => setReading('second')}>For {b.name}</button>}
        </nav>
        <div className="scroll">{page && <Decisions {...page} />}</div>
      </aside>

      {promoting && <Promote draft={draft} live={live} onClose={(text) => { setPromoting(false); if (text) setSaid({ text }) }} />}
    </div>
  )
}

interface SavedProps {
  bench: Bench; live: Setup; onBench: (b: Bench) => void; onDraft: (next: Setup, said: string) => void; onImport: () => void
  data: Dataset | null; busy: boolean; onFetch: (name: string) => void; onImportData: () => void; onDrop: (id: string) => void
}

function Saved({ bench, live, onBench, onDraft, onImport, data, busy, onFetch, onImportData, onDrop }: SavedProps) {
  const [name, setName] = useState('')
  const [thing, setThing] = useState('')
  const before = production.before()
  const { draft, experiments } = bench
  return (
    <>
      <h3>Keep this experiment</h3>
      <form className="row" onSubmit={(e) => { e.preventDefault(); onBench({ ...bench, experiments: [newExperiment(name, draft), ...experiments] }); setName('') }}>
        <input value={name} maxLength={40} placeholder="Name" aria-label="Name of the experiment" onChange={(e) => setName(e.target.value)} /><button type="submit">Save</button>
      </form>
      <ul className="saved">
        {experiments.map((e) => (
          <li key={e.id}><strong>{e.name}</strong><span>{e.made}</span>
            <button type="button" onClick={() => onDraft(structuredClone(e.setup), `Restored “${e.name}”.`)}>Restore</button>
            <button type="button" onClick={() => onBench({ ...bench, experiments: [newExperiment(`${e.name} copy`, e.setup), ...experiments] })}>Duplicate</button>
            <button type="button" onClick={() => onBench({ ...bench, experiments: experiments.filter((o) => o.id !== e.id) })}>Delete</button>
          </li>
        ))}
      </ul>
      <h3>Start over</h3>
      <p className="tip">These change the sandbox only. Your own archetypes in it are replaced, so save first.</p>
      <div className="row">
        <button type="button" onClick={() => onDraft(structuredClone(live), 'Back to what the app uses.')}>What the app uses</button>
        <button type="button" disabled={!before} onClick={() => before && onDraft(before, 'Back to what the app used before.')}>What it used before</button>
        <button type="button" onClick={() => onDraft({ ...DEFAULT_SETUP, formula: DEFAULT_FORMULA }, 'Back to the defaults.')}>Defaults</button>
      </div>
      <h3>Files</h3>
      <div className="row"><button type="button" onClick={() => download('void-setup', { void: 'setup', setup: draft })}>Export everything</button><button type="button" onClick={onImport}>Import</button></div>
      <h3>Freeze something new</h3>
      <p className="tip">Asks the sources once, and the AI once when a key is set. After that the dataset never changes.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (thing.trim()) onFetch(thing.trim()) }}>
        <input value={thing} maxLength={120} placeholder="Violin, Mount Fuji, Caffeine" aria-label="What to look up" onChange={(e) => setThing(e.target.value)} /><button type="submit" disabled={busy || !thing.trim()}>{busy ? 'Asking' : 'Freeze'}</button>
      </form>
      <div className="row">
        <button type="button" disabled={!data} onClick={() => data && download(data.label, data)}>Export this dataset</button>
        <button type="button" onClick={onImportData}>Import one</button>
        {data?.origin === 'frozen' && <button type="button" onClick={() => onDrop(data.id)}>Delete it</button>}
      </div>
    </>
  )
}

/** The only door from here to the app. It says what will change before anything does. */
function Promote({ draft, live, onClose }: { draft: Setup; live: Setup; onClose: (said?: string) => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [chosen, setChosen] = useState(() => draft.archetypes.slice(0, MOST_OWN).map((a) => a.id))
  useEffect(() => box.current!.showModal(), [])
  const next = useMemo((): Setup => {
    const archetypes = draft.archetypes.filter((a) => chosen.includes(a.id))
    return { ...draft, archetypes, start: draft.start && (isBuiltIn(draft.start) || chosen.includes(draft.start)) ? draft.start : null }
  }, [draft, chosen])
  const changes = changesBetween(live, next)
  const problems = problemsWith(draft.formula)
  return (
    <dialog ref={box} onClose={() => onClose()}>
      <h2>Use this in V.O.I.D?</h2>
      {draft.archetypes.length > 0 && (
        <fieldset>
          <legend>Your archetypes in the bar, {MOST_OWN} at most</legend>
          {draft.archetypes.map((a) => (
            <label key={a.id} className="check">
              <input type="checkbox" checked={chosen.includes(a.id)} disabled={!chosen.includes(a.id) && chosen.length >= MOST_OWN} onChange={(e) => setChosen(e.target.checked ? [...chosen, a.id] : chosen.filter((c) => c !== a.id))} />{a.name}
            </label>
          ))}
        </fieldset>
      )}
      <ul>{changes.length ? changes.map((c) => <li key={c}>{c}</li>) : <li>Nothing would change.</li>}</ul>
      {problems.map((p) => <p key={p} className="problem">{p}</p>)}
      <p className="tip">What the app uses now is kept, and can be brought back under “Saved”.</p>
      <div className="row">
        <button type="button" className="primary" disabled={!changes.length || problems.length > 0} onClick={() => onClose(production.promote(next) ? 'V.O.I.D uses this now.' : 'This browser does not allow storage, so nothing was changed.')}>Use it</button>
        <button type="button" onClick={() => onClose()}>Not yet</button>
      </div>
    </dialog>
  )
}

/** An imported dataset can hold anything. When it cannot be drawn, the rest of the sandbox goes on. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    return this.state.failed ? <p className="waiting problem">This dataset could not be drawn. Choose another one.</p> : this.props.children
  }
}

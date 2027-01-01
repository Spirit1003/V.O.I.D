import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { FIRST_MODE } from '../shared/modes.ts'
import type { Health } from '../shared/types.ts'
import { PACES, type PaceName } from './attention/dwell.ts'
import type { EyeGaze } from './attention/eyes/gaze.ts'
import { EyeTracker } from './attention/eyes/tracker.ts'
import { mouseGaze } from './attention/gaze.ts'
import { nearestMode } from './intel/archetypes.ts'
import { getHealth } from './intel/client.ts'
import { allOf, archetypeIn, production } from './intel/setup.ts'
import { type Pick, Session } from './session.ts'
import { EyeMarker, EyeSetup } from './ui/EyeSetup.tsx'
import { Knowledge } from './ui/Knowledge.tsx'
import { ModeBar } from './ui/ModeBar.tsx'
import { discard, LIMITS, openFile } from './media/import.ts'
import { Controls, Leave, Start } from './ui/Chrome.tsx'
import { Player } from './ui/Player.tsx'
import { useDrop } from './ui/useDrop.ts'
import { type Target, World } from './ui/World.tsx'
import type { Effort } from './vision/tracking/policy.ts'
import { Watcher } from './vision/tracking/watcher.ts'
import { DEMO_IDS, type Feed, type Imported, moves, openCamera, openDemo } from './world/feed.ts'

const session = new Session()
const tracker = new EyeTracker()
const watcher = new Watcher()
// For measuring on the computer at hand, by hand or by the benchmark.
Object.assign(window, { voidMetrics: () => watcher.meter.read(), voidTracks: () => watcher.now(performance.now()).map((t) => ({ ...t, followed: t.id === watcher.followed })) })

export interface Settings { pace: PaceName; mirrored: boolean; pick: Pick['by']; size: number; effort: Effort | 'auto' }

/** Long enough to read the hint over a film. */
const READING = 8000

const PICKS: Pick['by'][] = ['edge', 'circle', 'square']
const resized = (s: Settings, factor: number): Settings => ({ ...s, size: Math.min(0.95, Math.max(0.08, s.size * factor)) })

export function App() {
  const look = useSyncExternalStore(session.subscribe, session.get)
  const view = useViewSize()
  const [feed, setFeed] = useState<Feed | null>(null)
  const feedNow = useRef(feed)
  feedNow.current = feed
  const [started, setStarted] = useState(false)
  const [problem, setProblem] = useState('')
  const [health, setHealth] = useState<Health | null>(null)
  const setup = useSyncExternalStore(production.subscribe, production.get)
  const [stored, setStored] = useStored<{ mode: string }>('void.mode', { mode: FIRST_MODE })
  const everybody = useMemo(() => allOf(setup), [setup])
  const archetype = archetypeIn(setup, stored.mode)
  session.mode = nearestMode(archetype)
  const changeMode = useCallback((next: string) => setStored({ mode: next }), [setStored])
  // A chosen start wins over the one used last, once per visit.
  useEffect(() => {
    if (setup.start) setStored({ mode: setup.start })
  }, [])
  const [settings, setSettings] = useStored<Settings>('void.settings', { pace: 'natural', mirrored: false, pick: 'edge', size: 0.34, effort: 'auto' })
  watcher.wanted = settings.effort === 'auto' ? null : settings.effort
  const pick = useMemo((): Pick => ({ by: PICKS.includes(settings.pick) ? settings.pick : 'edge', size: settings.size }), [settings.pick, settings.size])
  const resize = useCallback((factor: number) => setSettings((s) => resized(s, factor)), [setSettings])
  const [target, setTarget] = useState<Target | null>(null)
  // Not remembered between visits: calibration only holds for how you are sitting now.
  const [eyes, setEyes] = useState<EyeGaze | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  const gaze = eyes ?? mouseGaze
  const eyesSay = useSyncExternalStore(tracker.subscribe, tracker.get)
  const steerByMouse = useCallback(() => {
    tracker.stop()
    setEyes(null)
    setCalibrating(false)
  }, [])
  const steerByEyes = useCallback((next: EyeGaze) => {
    setEyes(next)
    setCalibrating(false)
  }, [])
  useEffect(() => {
    if (eyesSay.status !== 'failed' || !eyes) return
    setEyes(null)
    setProblem(eyesSay.problem)
  }, [eyesSay, eyes])
  useEffect(() => {
    document.documentElement.dataset.look = eyes ? 'eyes' : 'mouse'
  }, [eyes])

  /** What was opened during this visit. Kept in memory only, and gone with the page. */
  const [library, setLibrary] = useState<Imported[]>([])
  const [opening, setOpening] = useState(false)
  /** Only the source chosen last may appear, however long an earlier one takes to open. */
  const choice = useRef(0)
  const change = useCallback(async (open: () => Promise<Feed>) => {
    const mine = ++choice.current
    try {
      const next = await open()
      if (mine !== choice.current) {
        if (next.kind === 'camera') next.stop()
        return false
      }
      session.release()
      // A camera that is opened again is a new source, so nothing can refer to the old one.
      if (feedNow.current?.kind === 'camera') session.memory.drop(feedNow.current.id)
      setProblem('')
      setFeed((old) => {
        if (old !== next) old?.stop()
        return next
      })
      return true
    } catch (error) {
      if (mine === choice.current) setProblem((error as Error).message)
      return false
    }
  }, [])

  const openFiles = useCallback(async (files: File[]) => {
    if (!files.length) return
    const mine = ++choice.current
    setOpening(true)
    setProblem('')
    const troubles: string[] = files.length > LIMITS.files ? [`Only the first ${LIMITS.files} files were opened.`] : []
    let first: Imported | null = null
    // One after another, because several films at once would fight over the decoder.
    for (const file of files.slice(0, LIMITS.files)) {
      try {
        const item = await openFile(file)
        setLibrary((l) => [...l, item])
        first ??= item
      } catch (error) {
        troubles.push(`${file.name}: ${(error as Error).message}`)
      }
    }
    setOpening(false)
    if (first && mine === choice.current && (await change(async () => first))) setStarted(true)
    if (troubles.length) setProblem(troubles.slice(0, 2).join(' '))
  }, [change])
  /** Choosing a file takes a moment, and in that moment everything a film needs is made ready. */
  const expectFilm = useCallback(() => void watcher.prepare(), [])
  const dropping = useDrop(openFiles, expectFilm)

  const remove = useCallback(async (item: Imported) => {
    if (item === feedNow.current) await change(() => openDemo(DEMO_IDS[0]))
    session.memory.drop(item.id)
    setLibrary((l) => l.filter((x) => x !== item))
    // After the page has let go of it.
    setTimeout(() => discard(item))
  }, [change])
  useEffect(() => {
    Object.assign(window, { voidThreads: () => (feed?.kind === 'video' ? feed.film.threads : []), voidStudied: () => feed?.kind === 'video' && feed.film.done })
  }, [feed])

  useEffect(() => {
    watcher.watch(started ? feed : null)
    if (!feed || feed.kind !== 'video' || !started) return
    const { element, film } = feed
    // After a jump the picture no longer connects to the one before, and numbers start again.
    const jumped = () => {
      session.memory.drop(feed.id, true)
      watcher.watch(feed)
    }
    const link = () => session.memory.link(feed.id, (w) => (w.seconds === null ? null : (film.threadAt(w.seconds, w.box)?.id ?? null)))
    // Not before it first stands still, or it would take its start away.
    const study = () => void film.study(watcher)
    element.addEventListener('seeking', jumped)
    element.addEventListener('pause', study)
    const stop = film.subscribe(link)
    return () => {
      element.removeEventListener('seeking', jumped)
      element.removeEventListener('pause', study)
      stop()
      film.rest()
    }
  }, [feed, started])

  // Something the detector does not know is followed through the film once somebody cares about it.
  const { where } = look
  useEffect(() => {
    if (look.phase !== 'known' || feed?.kind !== 'video' || !where || where.thread !== null || where.seconds === null || look.recalled) return
    const { film } = feed
    void film.trace(watcher, where.seconds, where.box).then((thread) => {
      if (!thread) return
      if (session.get().where === where) session.place({ ...where, thread: thread.id }, film.views(thread, where.seconds!, 3))
      else session.memory.link(where.source, (w) => (w.seconds === where.seconds ? thread.id : null))
    })
  }, [look.phase, where, feed])

  const looking = started && !calibrating && look.phase === 'look'
  useEffect(() => {
    if (!looking) return
    const press = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.toLowerCase() === 'f') setSettings((s) => ({ ...s, pick: PICKS[(PICKS.indexOf(s.pick) + 1) % PICKS.length] }))
      if (e.key === '+' || e.key === '=') resize(1.12)
      if (e.key === '-') resize(1 / 1.12)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [looking, setSettings, resize])

  // Read once, the way to look at things only stands in the way of the film.
  const [told, setTold] = useState('')
  useEffect(() => {
    if (!started || feed?.kind !== 'video') return
    const { id } = feed
    if (look.phase === 'known') return setTold(id)
    const timer = setTimeout(() => setTold(id), READING)
    return () => clearTimeout(timer)
  }, [feed, started, look.phase === 'known'])

  const first = useRef(false)
  useEffect(() => {
    if (first.current) return
    first.current = true
    void getHealth().then(setHealth)
    void change(() => openDemo(DEMO_IDS[0]))
  }, [change])

  const openDemoScene = async (id: string) => (await change(() => openDemo(id))) && setStarted(true)
  const openLive = async () => (await change(openCamera)) && setStarted(true)
  const onFrame = useCallback((rect: Target['rect'], dimmed: boolean, spot: Target['spot']) => setTarget({ rect, dimmed, spot }), [])

  const mirrored = settings.mirrored && feed?.kind === 'camera'
  return (
    <main className={`${started ? 'started' : 'waiting-to-start'} ${everybody.length > 5 ? 'crowded' : ''} ${feed?.kind === 'video' ? 'with-film' : ''}`}>
      {feed && (
        <World feed={feed} watcher={watcher} mirrored={mirrored} look={look} session={session} view={view} gaze={gaze}
          pace={PACES[settings.pace]} pick={pick} onResize={resize} watching={started && !calibrating} target={target} />
      )}
      {look.phase === 'known' && look.subject && (
        <Knowledge look={look} session={session} archetype={archetype} formula={setup.formula} view={view} gaze={gaze} onFrame={onFrame}
          onAgain={look.recorded ? undefined : () => feed && session.again(feed)} />
      )}
      {started ? (
        <>
          {look.phase === 'look' && feed && (
            <Controls told={told === feed.id} feed={feed} library={library} opening={opening} onOpen={(item) => void change(async () => item)} onFiles={openFiles} onChoosing={expectFilm} onRemove={remove} settings={settings} onSettings={setSettings} onResize={resize} onCamera={openLive} onDemo={openDemoScene} problem={problem} health={health}
              moving={moves(feed)} eyes={!!eyes} onEyes={() => { setProblem(''); setCalibrating(true) }} onMouse={steerByMouse} />
          )}
          {feed?.kind === 'video' && <Player key={feed.id} feed={feed} look={look} eyes={!!eyes} watcher={watcher} />}
          {look.phase === 'known' && <Leave look={look} session={session} />}
          <ModeBar all={everybody} current={archetype.id} onChange={changeMode} />
        </>
      ) : (
        <Start health={health} problem={problem} onCamera={openLive} onDemo={() => openDemoScene(DEMO_IDS[0])} onFiles={openFiles} onChoosing={expectFilm} opening={opening} />
      )}
      {eyes && !calibrating && <EyeMarker gaze={eyes} />}
      {dropping && <p className="drop" role="status"><b>Drop it anywhere</b>Photos and films stay on this computer.</p>}
      {calibrating && <EyeSetup tracker={tracker} onDone={steerByEyes} onCancel={eyes ? () => setCalibrating(false) : steerByMouse} />}
    </main>
  )
}

function useViewSize() {
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight })
  useEffect(() => {
    const read = () => setSize({ w: innerWidth, h: innerHeight })
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  return size
}

function useStored<T extends object>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      return { ...initial, ...JSON.parse(localStorage.getItem(key) ?? '{}') }
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Private browsing. The choice lasts until the page closes.
    }
  }, [key, value])
  return [value, setValue] as const
}

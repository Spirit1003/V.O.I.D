import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Pace } from '../attention/dwell.ts'
import type { GazeSource } from '../attention/gaze.ts'
import { Pursuit } from '../attention/pursuit.ts'
import { boxAt } from '../media/threads.ts'
import type { Where } from '../memory.ts'
import type { Look, Pick, Session } from '../session.ts'
import type { Evidence } from '../vision/evidence.ts'
import { Gallery } from '../vision/gallery.ts'
import { frameBox, pathFrom } from '../vision/outline.ts'
import { fallenWorld, type Subject } from '../vision/subject.ts'
import { iou, type Tracked } from '../vision/tracking/tracker.ts'
import type { Watcher } from '../vision/tracking/watcher.ts'
import { type Feed, feedSize, isImported, moves, secondsIn, snapshot } from '../world/feed.ts'
import { centre, containRect, coverRect, NO_ZOOM, type Point, pull, type Rect, scaleAbout, type Size, toFrame, toScreen, zoomAt, zoomedRect } from '../world/mapping.ts'
import { Glide } from './motion.ts'

/** How far the view leans in before the object is lifted out. */
const LEAN = 1.14

const STEPS = ['idle', 'notice', 'prepare', 'lock', 'confirm']

/** How long the gaze may wander from an open question before it counts as a no. */
const LOST_INTEREST = 3500

/** The picture moves under the gaze at least this fast, in pixels a second, before something nobody detected is followed. */
const UNDER_MOVES = 55
/** Between two attempts to find out what is under the gaze. */
const TRY_AGAIN = 800

export interface Target { rect: Rect; dimmed: boolean; spot: Point | null }

interface Props {
  feed: Feed
  watcher: Watcher
  mirrored: boolean
  look: Look
  session: Session
  view: Size
  gaze: GazeSource
  pace: Pace
  pick: Pick
  onResize: (factor: number) => void
  /** False while something else, such as the start screen, has the viewer's attention. */
  watching: boolean
  target: Target | null
}

/** Everything behind the information: the picture, the gaze, frozen time, and the object in flight. */
export function World({ feed, watcher, mirrored, look, session, view, gaze, pace, pick, onResize, watching, target }: Props) {
  const root = useRef<HTMLDivElement>(null)
  // A camera fills the view. What was imported is shown whole, and can be looked at more closely.
  const base = useMemo(() => (isImported(feed) ? containRect : coverRect)(feedSize(feed), view), [feed, view])
  const [zoom, setZoom] = useState(NO_ZOOM)
  useEffect(() => setZoom(NO_ZOOM), [base])
  const cover = useMemo(() => zoomedRect(base, zoom), [base, zoom])
  const live = useRef({ look, cover, mirrored, feed, pick, onResize, view })
  live.current = { look, cover, mirrored, feed, pick, onResize, view }
  const chased = useRef<SVGSVGElement>(null)
  const names = useRef<HTMLDivElement>(null)
  const memory = useSyncExternalStore(session.memory.subscribe, session.memory.get)
  const kept = useMemo(() => memory.filter((k) => k.where.source === feed.id), [memory, feed])
  const keptNow = useRef(kept)
  keptNow.current = kept

  // The gaze loop writes CSS variables straight to the page. React only hears about phase changes.
  useEffect(() => {
    if (!watching) return
    const el = root.current!
    const pursuit = new Pursuit(pace, gaze.radius)
    const gallery = new Gallery()
    const glide = new Glide()
    let point: Point | null = null
    let frame = 0
    let was = 'idle'
    let leftAt = 0
    /** The track that was asked to be followed closely, and when something was last asked. */
    let wished: number | null = null
    let wishedAt = 0
    let slidesSince = 0
    let last: Tracked | null = null
    let panning: Point | null = null

    const whereIs = (box: Rect, track: number | null): Where | null => {
      const { feed } = live.current
      if (feed.kind === 'demo') return null
      const seconds = secondsIn(feed)
      return { source: feed.id, track, thread: feed.kind === 'video' ? (feed.film.threadAt(seconds!, box)?.id ?? null) : null, box, seconds, moving: moves(feed) }
    }
    /** Says which thing was chosen, and looks for other moments that show more of it. */
    const place = (box: Rect, track: number | null, others: Evidence[] = []) => {
      const { feed } = live.current
      const where = whereIs(box, track)
      if (!where) return
      const thread = feed.kind === 'video' && where.thread !== null ? feed.film.thread(where.thread) : null
      const more = feed.kind === 'video' && thread ? feed.film.views(thread, where.seconds!, 2) : others.length ? Promise.resolve(others) : null
      session.place(where, more)
    }
    /** Takes the best frame so far of what is followed. False when there is none yet. */
    const pickFrame = () => {
      const best = gallery.best()
      if (!best) return false
      session.catch(best.subject, best.seconds)
      place(last?.box ?? best.box, pursuit.id, best.others)
      return true
    }
    /** Keeps the worker on what the viewer looks at, also when nobody detected it. */
    const ask = (dwell: { id: number | null; progress: number }, tracks: Tracked[], at: Point | null, now: number, cover: Rect) => {
      const { id } = dwell
      if (id !== null && id !== wished) {
        if (dwell.progress < 0.08 || now - wishedAt < 150) return
        const box = tracks.find((t) => t.id === id)?.box
        if (!box) return
        wished = id
        wishedAt = now
        const on = at && at.x > box.x && at.x < box.x + box.w && at.y > box.y && at.y < box.y + box.h ? at : centre(box)
        void watcher.follow({ at: on, id }).then((got) => {
          if (got === null || got === id || pursuit.id !== id) return
          pursuit.adopt(got)
          wished = got
        })
      } else if (id === null) {
        if (wished !== null) watcher.release()
        wished = null
        slidesSince = at && watcher.under * cover.w > UNDER_MOVES ? slidesSince || now : 0
        if (!at || !slidesSince || now - slidesSince < 180 || now - wishedAt < TRY_AGAIN || live.current.look.phase !== 'look') return
        wishedAt = now
        void watcher.follow({ at, id: null }).then((got) => {
          if (got === null || pursuit.id !== null || !point) return
          pursuit.begin(got, point)
          wished = got
        })
      }
    }
    const draw = (tracks: Tracked[], cover: Rect, mirrored: boolean, now: number, id: number | null, lost: boolean, lean: number) => {
      const svg = chased.current!
      const mine = tracks.find((t) => t.id === id)
      if (mine) last = mine
      svg.classList.toggle('on', !!mine && live.current.look.phase !== 'known')
      svg.classList.toggle('lost', lost)
      if (!mine) return glide.clear()
      const shown = glide.to(mine.id, mine.box, watcher.followed === id ? watcher.edge : null, now)
      const at = toScreen(shown.box, cover, mirrored)
      const middle = centre(at)
      el.style.setProperty('--ox', `${middle.x}px`)
      el.style.setProperty('--oy', `${middle.y}px`)
      const path = pathFrom(mirrored ? shown.edge.map((p) => ({ x: 1 - p.x, y: p.y })) : shown.edge, scaleAbout(at, middle, lean))
      svg.querySelectorAll('path').forEach((p) => p.setAttribute('d', path))
      const text = svg.querySelector('text')!
      text.setAttribute('x', String(middle.x))
      text.setAttribute('y', String(Math.min(live.current.view.h - 20, at.y + at.h + 28)))
    }
    /** Names of what is already known stay with their things. */
    const label = (tracks: Tracked[], cover: Rect, mirrored: boolean) => {
      const tags = names.current?.children
      if (!tags?.length) return
      const { feed, look } = live.current
      keptNow.current.forEach(({ where }, i) => {
        const tag = tags[i] as HTMLElement | undefined
        if (!tag) return
        const thread = feed.kind === 'video' && where.thread !== null ? feed.film.thread(where.thread) : null
        const track = tracks.find((t) => t.id === where.track && t.sight !== 'lost' && t.sight !== 'hidden')
        const box = track?.box ?? (thread ? boxAt(thread, secondsIn(feed)!) : !where.moving || (where.seconds !== null && Math.abs(where.seconds - (secondsIn(feed) ?? 0)) < 0.3) ? where.box : null)
        tag.style.opacity = box && look.phase === 'look' ? '1' : '0'
        if (!box) return
        const r = toScreen(box, cover, mirrored)
        tag.style.transform = `translate(${r.x + r.w / 2}px, ${Math.min(live.current.view.h - 168, r.y + r.h + 8)}px) translateX(-50%)`
      })
    }
    const stop = gaze.subscribe({
      gaze: (p) => { point = p },
      cancel: () => {
        pursuit.reset()
        if (live.current.look.phase === 'known') session.back()
        else session.release()
      },
    })
    // Scrolling makes the frame larger or smaller, and the look starts over with the new one.
    const scroll = (e: WheelEvent) => {
      const { look, pick, onResize, feed, view } = live.current
      if (isImported(feed) && (pick.by === 'edge' || e.ctrlKey) && look.phase !== 'known' && !(e.target as Element).closest('[data-ui]')) {
        // A pinch arrives as a wheel with Ctrl, and would make the whole page larger.
        e.preventDefault()
        pursuit.restart()
        session.release()
        const by = Math.exp(-Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY) * (e.ctrlKey ? 0.012 : 0.0022)))
        return setZoom((z) => zoomAt(z, by, { x: e.clientX, y: e.clientY }, base, view))
      }
      if (pick.by === 'edge' || look.phase === 'known' || e.ctrlKey || (e.target as Element).closest('[data-ui]')) return
      onResize(Math.exp(-Math.sign(e.deltaY) * Math.min(0.12, Math.abs(e.deltaY) * 0.0012)))
      pursuit.restart()
      session.release()
    }
    window.addEventListener('wheel', scroll, { passive: false })
    const held = new AbortController()
    const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) => window.addEventListener(type, run, { signal: held.signal })
    // Dragging pulls the picture aside once there is more of it than fits.
    on('pointerdown', (e) => {
      const { feed, look } = live.current
      if (e.pointerType === 'mouse' && e.button === 0 && isImported(feed) && look.phase === 'look' && !(e.target as Element).closest('[data-ui]')) panning = { x: e.clientX, y: e.clientY }
    })
    on('pointermove', (e) => {
      if (!panning) return
      const [dx, dy] = [e.clientX - panning.x, e.clientY - panning.y]
      panning = { x: e.clientX, y: e.clientY }
      setZoom((z) => (z.k > 1 ? pull(z, dx, dy, base, live.current.view) : z))
    })
    on('pointerup', () => { panning = null })
    on('blur', () => { panning = null })
    on('keydown', (e) => {
      const { feed, pick, look, view } = live.current
      if (!isImported(feed) || pick.by !== 'edge' || look.phase === 'known' || e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return
      const by = { '+': 1.3, '=': 1.3, '-': 1 / 1.3, '0': 0 }[e.key]
      if (by !== undefined) setZoom((z) => (by ? zoomAt(z, by, point ?? { x: view.w / 2, y: view.h / 2 }, base, view) : NO_ZOOM))
    })
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const { look, cover, mirrored, feed, pick } = live.current
      // Only an edge can be followed. A frame placed by hand stays where the hand is.
      const following = moves(feed) && pick.by === 'edge'
      const tracks = following ? watcher.now(now) : []
      // In a film that stands still nothing moves, and no frame would come to lift anything out of.
      const frozen = feed.kind === 'video' && feed.element.paused && pursuit.id === null
      const at = point && !panning ? toFrame(point, cover, mirrored) : null
      watcher.gaze = following && at && at.x > 0 && at.x < 1 && at.y > 0 && at.y < 1 ? at : null
      watcher.idle = look.phase === 'known' || !following
      // Studying the film shares the worker with following, so it waits while somebody looks at something.
      if (feed.kind === 'video') feed.film.hold = look.phase === 'hold' || pursuit.id !== null
      label(tracks, cover, mirrored)
      if (look.phase === 'known') {
        draw([], cover, mirrored, now, null, false, 1)
        if (was !== 'known') pursuit.reset()
        was = 'known'
        return
      }
      // A question is open. Time stands still, and only turning to something else for a while lets go.
      if (look.asking) {
        if (was !== 'asking') {
          pursuit.update(point, now)
          pursuit.reset()
          el.style.setProperty('--drawn', '1')
          leftAt = 0
        }
        was = 'asking'
        const away = point && look.subject && !within(point, toScreen(look.subject.outline.box, cover, mirrored), 90)
        leftAt = away ? leftAt || now : 0
        if (leftAt && now - leftAt > LOST_INTEREST) session.release()
        return
      }
      if (was === 'known' || was === 'asking') {
        pursuit.update(point, now)
        pursuit.reset()
      }
      const runners = look.phase === 'hold' && !look.live ? [] : tracks.map((t) => ({
        id: t.id, box: toScreen(t.box, cover, mirrored), speed: frozen ? 0 : Math.hypot(t.velocity.x * cover.w, t.velocity.y * cover.h), lost: t.sight === 'lost' || t.sight === 'hidden',
      }))
      const dwell = pursuit.update(panning ? null : point, now, runners)
      const { phase, progress, anchor, id } = dwell
      if (following && !frozen) ask(dwell, tracks, at, now, cover)
      if (id === null && was === 'idle') gallery.clear()
      if (id !== null && watcher.clarity !== null && watcher.followed === id && !dwell.lost) {
        const mine = tracks.find((t) => t.id === id)
        if (mine) gallery.offer(() => snapshot(feed), mine.box, watcher.heart, watcher.clarity, secondsIn(feed), now)
        watcher.clarity = null
      }
      const from = pace.prepare / pace.confirm
      const lean = Math.max(0, (progress * pace.confirm - pace.lock) / (pace.confirm - pace.lock))
      el.style.setProperty('--focus', String(progress))
      el.style.setProperty('--drawn', String(Math.max(0, (progress - from) / (1 - from))))
      const closer = 1 + (LEAN - 1) * lean * lean * (3 - 2 * lean)
      el.style.setProperty('--lean', String(closer))
      draw(tracks, cover, mirrored, now, id, dwell.lost, closer)
      el.dataset.chase = id === null ? '' : dwell.lost ? 'lost' : 'on'
      if (point) {
        el.style.setProperty('--gx', `${point.x}px`)
        el.style.setProperty('--gy', `${point.y}px`)
        if (pick.by !== 'edge') {
          const { w, h } = feedSize(feed)
          const box = toScreen(frameBox(toFrame(point, cover, mirrored), w / h, pick.size), cover, mirrored)
          for (const side of ['x', 'y', 'w', 'h'] as const) el.style.setProperty(`--l${side}`, `${box[side]}px`)
        }
      }
      el.dataset.gaze = point ? phase : 'away'
      if (phase !== was) {
        if ((phase === 'idle' || phase === 'notice') && look.phase === 'hold') session.release()
        // A busy browser can skip a step, so whatever was passed over is caught up on, in order.
        const passed = (step: string) => STEPS.indexOf(phase) >= STEPS.indexOf(step) && STEPS.indexOf(was) < STEPS.indexOf(step)
        if (passed('prepare') && id !== null) session.chase()
        else if (passed('prepare') && anchor) {
          const at = toFrame(anchor, cover, mirrored)
          if (at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1) {
            session.hold(snapshot(feed), at, pick, secondsIn(feed))
            const { subject } = session.get()
            const known = subject && tracks.find((t) => iou(t.box, subject.outline.box) > 0.5)
            if (subject && !subject.framed) place(subject.outline.box, known ? known.id : null)
          }
        }
        if (passed('lock')) {
          if (session.get().offer) session.ask()
          // Nothing good enough yet: the next frames get another chance, until the look is confirmed.
          else if (!session.get().live || pickFrame()) session.identify(feed)
        }
        // An open question is answered by the viewer, not by the clock.
        if (passed('confirm') && !session.get().asking) {
          const { live, subject } = session.get()
          if (!live) session.confirm()
          else if (subject || pickFrame()) {
            session.identify(feed)
            session.confirm(last && scaleAbout(toScreen(last.box, cover, mirrored), centre(toScreen(last.box, cover, mirrored)), closer))
          } else session.release()
        }
      }
      was = phase
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('wheel', scroll)
      held.abort()
      if (wished !== null) watcher.release()
      stop()
    }
  }, [watching, gaze, pace, session, watcher, base])

  const picture = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    picture.current!.replaceChildren(feed.element)
  }, [feed])

  // The last frame looked at stays behind the information, also after following an alternative.
  const held = useRef<Subject | null>(null)
  if (look.phase === 'hold') held.current = look.subject
  // What moves is followed in the living picture, and its frame is only shown once it has been lifted out.
  const still = look.phase === 'look' || (look.phase === 'hold' && look.live) ? null : held.current
  const fallen = useMemo(() => still && fallenWorld(still.still), [still])

  const place: CSSProperties = { left: cover.x, top: cover.y, width: cover.w, height: cover.h, transform: mirrored ? 'scaleX(-1)' : undefined }
  const subject = look.shown?.subject ?? look.subject
  const own = subject && subject === still ? subject : null
  const heldBox = own && toScreen(own.outline.box, cover, mirrored)
  const origin = heldBox && centre(heldBox)
  const facing = (points: Point[]) => (mirrored ? points.map((p) => ({ x: 1 - p.x, y: p.y })) : points)
  const points = own && facing(own.outline.points)
  const offered = look.asking && look.offer ? { box: toScreen(look.offer.outline.box, cover, mirrored), points: facing(look.offer.outline.points) } : null

  return (
    <div ref={root} className={`world ${look.phase} ${look.asking ? 'asking' : ''} ${look.live ? 'live' : ''}`} data-gaze="away">
      {isImported(feed) && <Canvas canvas={feed.backdrop} className="backdrop" />}
      <div className="lean" style={origin ? { transformOrigin: `${origin.x}px ${origin.y}px` } : undefined}>
        <div ref={picture} className="picture" style={place} />
        {still && <Canvas canvas={still.still} className="picture" style={place} />}
        {fallen && <Canvas canvas={fallen} className="picture fallen" style={place} />}
      </div>
      <div className="vignette" />
      <svg ref={chased} className="chased" aria-hidden="true"><path className="whole" /><path className="drawn" pathLength={1} /><text>Out of sight. Waiting for it</text></svg>
      <div ref={names} className="known-names">{kept.map(({ look: l }, i) => <p key={`${i}${l.identity!.name}`}>{l.identity!.name}</p>)}</div>
      {look.phase === 'hold' && own && (
        <svg className="tracing lean" style={{ transformOrigin: `${origin!.x}px ${origin!.y}px` }} aria-hidden="true">
          <path className={own.exact && !own.doubtful ? '' : 'loose'} d={pathFrom(points!, heldBox!)} pathLength={1} />
          {offered && <path className="offered" d={pathFrom(offered.points, offered.box)} />}
        </svg>
      )}
      {pick.by !== 'edge' && look.phase === 'look' && <div className={`lens ${pick.by}`} />}
      <div className="eye"><i /></div>
      {look.asking && offered && (
        <Question exact={!!own?.exact} at={offered.box} view={view} onAnswer={(framed) => session.answer(framed, feed)} onLeave={() => session.release()} />
      )}
      {look.phase === 'known' && subject && target && (
        <Lifted key={subject.id} subject={subject} target={target} searching={!look.identity && !look.error && !look.done}
          from={look.from ?? (heldBox && origin ? scaleAbout(heldBox, origin, LEAN) : null)} />
      )}
    </div>
  )
}

const within = (p: Point, r: Rect, reach: number) => p.x > r.x - reach && p.x < r.x + r.w + reach && p.y > r.y - reach && p.y < r.y + r.h + reach

const PANEL = { w: 450, h: 150 }

/** Asked beside the frame, never on top of what is being asked about, unless there is no room. */
function Question({ exact, at, view, onAnswer, onLeave }: { exact: boolean; at: Rect; view: Size; onAnswer: (framed: boolean) => void; onLeave: () => void }) {
  const right = at.x + at.w + 28
  const narrow = view.w < 820
  const x = narrow ? (view.w - Math.min(PANEL.w, view.w - 24)) / 2 : right + PANEL.w + 16 < view.w ? right : Math.max(16, at.x - PANEL.w - 28)
  const y = narrow ? view.h - PANEL.h - 40 : Math.min(view.h - PANEL.h - 24, Math.max(24, at.y + at.h / 2 - PANEL.h / 2))
  useEffect(() => {
    const enter = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.target instanceof HTMLButtonElement) return
      onAnswer(true)
    }
    window.addEventListener('keydown', enter)
    return () => window.removeEventListener('keydown', enter)
  })
  return (
    <section className="question" data-ui role="alertdialog" aria-label="Which shape?" style={{ transform: `translate(${x}px, ${y}px)` }}>
      <p>{exact ? 'The edge here is not clear.' : 'I cannot find an edge here.'} Use a circle around this spot instead?</p>
      <div className="choices">
        <button type="button" className="primary" onClick={() => onAnswer(true)}>Use the circle</button>
        {exact && <button type="button" onClick={() => onAnswer(false)}>Keep the outline</button>}
        <button type="button" onClick={onLeave}>Let go</button>
      </div>
    </section>
  )
}

function Canvas({ canvas, className, style }: { canvas: HTMLCanvasElement; className: string; style?: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => box.current!.replaceChildren(canvas), [canvas])
  return <div ref={box} className={className} style={style} />
}

/** The object on its way to its place, and once there, its outline. */
export function Lifted({ subject, target: { rect, dimmed, spot }, from, searching }: { subject: Subject; target: Target; from: Rect | null; searching: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const { width, height } = subject.cutout
  const fly = (r: Rect) => `translate(${r.x}px, ${r.y}px) scale(${r.w / width}, ${r.h / height})`

  useLayoutEffect(() => {
    const el = box.current!
    el.replaceChildren(subject.cutout)
    // Not from the world: it takes the place of the picture before it.
    if (!from) el.classList.add('fresh')
    if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.style.transition = 'none'
    el.style.transform = fly(from)
    el.getBoundingClientRect()
    el.style.transition = ''
    el.style.transform = fly(rect)
  }, [])

  return (
    <div className={`lifted ${dimmed ? 'dimmed' : ''}`} style={{ '--accent': subject.accent } as CSSProperties}>
      <div className="contact" style={{ transform: `translate(${rect.x + rect.w / 2}px, ${rect.y + rect.h}px)`, width: rect.w * 1.1 }} />
      <div ref={box} className="cutout" style={{
        width, height, transform: fly(rect),
        maskImage: spot ? `radial-gradient(circle at ${spot.x * 100}% ${spot.y * 100}%, #000 14%, rgb(0 0 0 / .28) 40%)` : undefined,
      }} />
      <svg className={`tracing ${searching ? 'searching' : 'settled'}`} aria-hidden="true">
        <path d={pathFrom(subject.outline.points, rect)} pathLength={1} />
      </svg>
    </div>
  )
}

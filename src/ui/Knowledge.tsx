import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SOURCES } from '../../shared/sources.ts'
import type { Fact } from '../../shared/types.ts'
import type { GazeSource } from '../attention/gaze.ts'
import { type Archetype, nearestMode } from '../intel/archetypes.ts'
import { compose, type Plan, type Ranked, type Scene } from '../intel/compose.ts'
import { readingOf } from '../intel/reading.ts'
import type { Formula } from '../intel/score.ts'
import { speech } from '../intel/speech.ts'
import { player } from '../music/player.ts'
import type { Look, Session } from '../session.ts'
import type { Rect, Size } from '../world/mapping.ts'
import { Apis } from './Apis.tsx'
import { Caution } from './Caution.tsx'
import { FILM } from './Film.tsx'
import { arrange, frameFor, GAP, MARGIN, type Placement, type Shape, type Side, widthOf } from './layout.ts'
import { Choice, Hold, isColour, isTake, OBJECT, Offer, type Offered, type Taken } from './Offer.tsx'
import { FactValue, footnote, holds, mixedIn, prefersRight } from './shapes.tsx'
import { Anatomy } from './stages/Anatomy.tsx'
import { Listen } from './stages/Listen.tsx'
import { lineUp, Shelf } from './stages/Shelf.tsx'
import { Studio } from './stages/Studio.tsx'
import { Territory } from './stages/Territory.tsx'
import { Timeline } from './stages/Timeline.tsx'
import { copyPicture, copyText, savePicture } from './take.ts'
import { Title } from './Title.tsx'
import { useAttention } from './useAttention.ts'
import { useColours } from './useColours.ts'
import { useEnding } from './useEnding.ts'
import { useVoice } from './useVoice.ts'
import { Views } from './Views.tsx'

interface Props {
  look: Look
  /** Only following and swapping pictures, so that a page can also be shown without a live look behind it. */
  session: Pick<Session, 'show' | 'explore'>
  archetype: Archetype
  formula: Formula
  view: Size
  gaze: GazeSource
  /** Tells the world where the object has to go. */
  onFrame: (object: Rect, dimmed: boolean, spot: { x: number; y: number } | null) => void
  /** Hears what was chosen and why, and what then found no room beside the outline. */
  onPlan?: (plan: Plan, moved: string[]) => void
  /** Asks about the same picture once more. Missing when that would give the same recording. */
  onAgain?: () => void
}

/** Plans, measures and places everything known about the subject. */
export function Knowledge({ look, session, archetype, formula, view, gaze, onFrame, onPlan, onAgain }: Props) {
  const own = look.subject!
  const subject = look.shown?.subject ?? own
  const { box, profile } = subject.outline
  const shape: Shape = useMemo(
    () => ({ aspect: (box.w * subject.frame.w) / (box.h * subject.frame.h), profile }),
    [subject],
  )
  const category = look.identity?.category ?? 'object'

  // Nothing moves while you are reading it: new facts wait until you look away.
  const reading = useRef(false)
  const shownFacts = useRef(look.facts)
  if (!reading.current || look.facts.length < shownFacts.current.length) shownFacts.current = look.facts
  const palette = useColours(own, look.views, !!look.identity?.brand)
  const arrived = shownFacts.current
  const name = look.identity?.name
  const mine = look.depth === 0 && own.cutout.width > 8
  const facts = useMemo(() => {
    if (!name) return arrived
    // Parts were placed on the viewer's own picture. On another one they would point at the wrong spots.
    const placed = look.shown ? arrived.map(unplaced) : arrived
    return [...placed, ...(palette ? [palette] : [])]
  }, [arrived, palette, name, !look.shown])
  /** Somebody who explains things can have it said for them. */
  const telling = look.identity && nearestMode(archetype) === 'guide' ? speech(look.identity, facts) : null
  const voice = useVoice()
  const [offered, setOffered] = useState<Offered | null>(null)
  const [taken, setTaken] = useState<Taken | null>(null)
  useEffect(() => () => {
    player.stop()
    voice.hush()
  }, [own.id, name])

  const root = useRef<HTMLDivElement>(null)
  const previousScene = useRef<{ scene: Scene; subject: number; viewer: string } | null>(null)
  const plan = useMemo(() => {
    const before = previousScene.current
    // A changed formula is judged afresh. Only new facts have to respect what is on screen.
    const viewer = JSON.stringify([archetype, formula])
    const previous = before?.subject === subject.id && before.viewer === viewer ? before.scene : undefined
    const next = compose(facts, { category, archetype, formula, previous })
    previousScene.current = { scene: next.scene, subject: subject.id, viewer }
    return next
  }, [facts, category, archetype, formula, subject.id])
  const { scene, stage, facts: ranked, cautions } = plan

  const peers = stage?.fact.value.shape === 'peers' ? stage.fact.value : null
  const lineup = useMemo(() => peers && lineUp(peers.peers, peers.self, peers.axis, view.w * 0.76 - 2 * MARGIN - 2 * GAP), [peers, view.w])
  const frame = useMemo(() => frameFor(view, frameScene(scene, view), shape, lineup?.rank), [view, scene, shape, lineup])
  const inline = frame.narrow && stage ? [stage] : []
  const blocksOf = [...inline, ...ranked]

  /** Where something is on the page, which can itself be drawn at another scale. */
  const placeOf = (id: string): Rect => {
    const el = document.querySelector(`[data-fact="${CSS.escape(id)}"]:not([inert] *)`)!
    const r = (el.querySelector('.swatch') ?? el).getBoundingClientRect()
    const page = root.current!.parentElement!.getBoundingClientRect()
    const k = page.width / view.w
    return { x: (r.x - page.x) / k, y: (r.y - page.y) / k, w: r.width / k, h: r.height / k }
  }
  const choose = async (id: string) => {
    const colours = facts.flatMap((f) => (f.value.shape === 'palette' ? f.value.colours.map((c) => c.hex) : []))
    const said = id === 'take:copy' ? await copyPicture(own.cutout)
      : id === 'take:save' ? await savePicture(own.cutout, name ?? '')
      : id === 'take:colour' ? await copyText(offered!.for.slice(7))
      : id === 'take:colours' ? await copyText(colours.join('\n'))
      : await copyText(telling ?? '')
    setTaken({ id, said })
  }

  const open = useAttention(gaze, true, (id) => {
    if (id === OBJECT) return setOffered({ for: id, at: frame.object })
    if (isColour(id)) return setOffered({ for: id, at: placeOf(id) })
    if (isTake(id) || id === 'tell:copy') return void choose(id)
    if (id === 'tell:say') {
      if (voice.talking) return voice.hush()
      player.rest()
      return voice.say(telling ?? '')
    }
    // One sound at a time.
    if (id.startsWith('track:') || id === FILM) voice.hush()
    if (id === 'view:own') return void session.show(null)
    if (id.startsWith('view:')) return void session.show(look.views[Number(id.slice(5))])
    if (id.startsWith('track:')) {
      const track = facts.flatMap((f) => (f.value.shape === 'tracks' ? f.value.tracks : [])).find((t) => t.name === id.slice(6))
      if (track) return player.toggle(track)
      const sound = facts.flatMap((f) => (f.value.shape === 'recordings' ? f.value.sounds : [])).find((s) => s.name === id.slice(6))
      return sound && player.toggle(sound, false)
    }
    if (id === FILM) return void window.dispatchEvent(new Event(FILM))
    if (id.startsWith('name:')) return void session.explore(id.slice(5))
    if (!id.startsWith('peer:')) return
    // Neighbours can be followed wherever they are shown, on the shelf or in a block.
    const peer = facts.flatMap((f) => (f.value.shape === 'peers' ? f.value.peers : [])).find((p) => p.name === id.slice(5))
    const tile = document.querySelector(`[data-fact="${CSS.escape(id)}"] .stand`)?.getBoundingClientRect()
    if (peer) void session.explore(peer.name, { category: category === 'person' ? undefined : category, code: peer.code, image: peer.image, from: tile && { x: tile.x, y: tile.y, w: tile.width, h: tile.height } })
  })
  // The gaze rests on the object when it is lifted out, and must not hold up the facts.
  reading.current = open !== null && open !== OBJECT
  /** While choosing what to take, the thing itself stays the one looked at. */
  const focus = open && isTake(open) ? (offered?.for ?? null) : open
  // These are not part of the page, so looking at them dims nothing.
  const lit = focus && !/^(view:|tell:|apis$|object$)/.test(focus) ? focus : null
  // A film is watched, so it pauses by itself. Sound is listened to, and goes on while the gaze is elsewhere.
  useEffect(() => {
    setOffered((o) => (o && (open === o.for || (open && isTake(open))) ? o : null))
    setTaken((t) => (t?.id === open ? t : null))
  }, [open])

  const saying = useEnding(open, voice.talking ? 'tell:say' : null, voice.since)
  // Nothing may sound without being there to stop it, as after a change of mode.
  useEffect(() => {
    const { track } = player.get()
    if (track && !document.querySelector(`[data-fact="${CSS.escape(`track:${track}`)}"]:not([inert] *)`)) player.rest()
    if (!telling) voice.hush()
  }, [archetype.id])
  const [sizes, setSizes] = useState<Record<string, { h: number; extra: number }>>({})
  useLayoutEffect(() => {
    const next: typeof sizes = {}
    for (const el of root.current!.querySelectorAll<HTMLElement>('[data-block]')) {
      // Detail floating on its own surface takes no room in the block, so there is nothing to subtract.
      const extra = el.classList.contains('over') ? 0 : (el.querySelector<HTMLElement>(':scope > .more')?.offsetHeight ?? 0)
      next[el.dataset.block!] = { h: el.offsetHeight - extra, extra }
    }
    if (JSON.stringify(next) !== JSON.stringify(sizes)) setSizes(next)
  })

  const widths = useMemo(() => {
    const out: Record<string, number> = { title: widthOf('title', frame, 'left') }
    for (const r of blocksOf) out[r.id] = Math.round(widthOf(r.tier, frame) * (frame.narrow ? 1 : ROOM[archetype.widgets[r.widget]?.room ?? 'normal']))
    return out
  }, [frame, archetype, blocksOf.map((r) => r.id + r.tier).join()])

  const measured = blocksOf.every((r) => sizes[r.id]) && !!sizes.title
  const arranged = (those: Ranked[]) => arrange({
    frame, shape, widths,
    blocks: [{ id: 'title', h: sizes.title?.h ?? 120 }, ...those.map((r) => ({ id: r.id, h: sizes[r.id]?.h ?? 100, prefers: prefersRight(r.fact) ? ('right' as Side) : undefined }))],
    taken: (scene === 'anatomy' || scene === 'listen') && !frame.narrow ? 'right' : undefined,
    open: open && sizes[open] ? { id: open, extra: sizes[open].extra } : undefined,
  })
  // Where only one side is free, a film can push out all the words the mode is about. Then the film gives way.
  const media = blocksOf.find((r) => readingOf(r.fact) === 'media')
  const all = arranged(blocksOf)
  const tells = (l: typeof all) => blocksOf.some((r) => readingOf(r.fact) === 'sentence' && l.placed[r.id])
  const without = media && all.overflow.length > 0 && !tells(all) ? arranged(blocksOf.filter((r) => r !== media)) : null
  const layout = without && tells(without) ? { ...without, overflow: [...without.overflow, media!.id] } : all

  const part = open?.startsWith('part:') && stage?.fact.value.shape === 'parts' ? stage.fact.value.parts[Number(open.slice(5))] : null
  const spot = part ? { x: (part.x - box.x) / box.w, y: (part.y - box.y) / box.h } : null
  const { x, y, w, h } = frame.object
  useLayoutEffect(() => onFrame({ x, y, w, h }, open === 'stage', spot), [x, y, w, h, open, spot?.x, spot?.y])

  const moved = layout.overflow.join()
  useEffect(() => { if (measured) onPlan?.(plan, moved ? moved.split(',') : []) }, [plan, moved, measured, onPlan])
  return (
    <>
    <div ref={root} className={`knowledge ${scene} ${frame.narrow ? 'narrow' : ''} ${open === 'stage' ? 'staged' : ''}`}
      style={{ '--accent': subject.accent, top: frame.narrow ? frame.top - 16 : undefined } as CSSProperties}
      data-scene={scene}>
      {!frame.narrow && (stage?.fact.value.shape === 'places' || stage?.fact.value.shape === 'point') && (
        <Territory key={subject.id} {...(stage.fact.value.shape === 'places' ? { tiles: stage.fact.value.tiles, count: stage.fact.value.count } : { tiles: null, point: stage.fact.value })} frame={frame} view={view} accent={subject.accent} open={open === 'stage'} />
      )}
      {!frame.narrow && stage?.fact.value.shape === 'parts' && (
        <Anatomy key={subject.id} parts={stage.fact.value.parts} frame={frame} shape={shape} box={box} viewWidth={view.w} open={open} />
      )}
      {!frame.narrow && stage?.fact.value.shape === 'palette' && (
        <Studio key={subject.id} colours={stage.fact.value.colours} frame={frame} viewWidth={view.w} open={lit} />
      )}
      {!frame.narrow && stage?.fact.value.shape === 'tracks' && (
        <Listen key={subject.id} tracks={stage.fact.value.tracks} frame={frame} viewWidth={view.w} accent={subject.accent} open={open} credit={stage.fact.source?.name ?? ''} />
      )}
      {!frame.narrow && stage?.fact.value.shape === 'timeline' && (
        <Timeline key={subject.id} moments={stage.fact.value.moments} mixed={mixedIn(stage.fact.value.moments)} frame={frame} viewWidth={view.w} open={open} />
      )}
      {!frame.narrow && peers && lineup && (
        <Shelf key={subject.id} lineup={lineup} axis={peers.axis} self={peers.self} frame={frame} viewWidth={view.w} open={open} />
      )}

      <div className="column" style={frame.narrow ? { height: layout.height, marginTop: 16 - frame.top } : undefined}>
        <section className={`block title side-${layout.placed.title?.side}`} data-block="title" style={at(layout.placed.title, widths.title)}>
          <Title look={look} session={session} width={widths.title} onAgain={look.depth === 0 ? onAgain : undefined}>
            {cautions.map((c) => <Caution key={c.id} fact={c.fact} open={open === c.id}><More ranked={c} /></Caution>)}
            {telling && (
              <div className="tell" role="group" aria-label="Tell somebody">
                <Choice id="tell:say" label={!voice.talking ? 'Say it aloud' : saying ? 'Keep looking to stop' : 'Speaking'} open={open} taken={null} playing={voice.talking} ending={!!saying} />
                <Choice id="tell:copy" label="Copy the text" open={open} taken={taken} />
              </div>
            )}
          </Title>
        </section>
        {blocksOf.map((r, i) => {
          const place = layout.placed[r.id]
          const inside = !!focus && holds(r.fact, focus)
          const isOpen = open === r.id && !!place
          return (
            <article key={`${subject.id}:${r.id}`} data-block={r.id} data-fact={place ? r.id : undefined} tabIndex={place ? 0 : -1} inert={!place}
              className={`block fact ${r.tier} side-${place?.side ?? 'left'} ${measured && place ? 'in' : ''} ${inside ? '' : isOpen ? `on ${layout.clear ? '' : 'over'}` : lit ? 'off' : ''}`}
              style={{ ...at(place, widths[r.id]), '--i': i } as CSSProperties}>
              <Label ranked={r} />
              <FactValue fact={r.fact} tier={r.tier} subject={own} category={category} figure={look.figure} open={place ? focus : null} />
              {isOpen && <More ranked={r} />}
            </article>
          )
        })}
      </div>
      {stage && scene === 'territory' && !frame.narrow && (
        <p className={`map-note ${open === 'stage' ? 'open' : ''}`}>
          {stage.fact.value.shape === 'places' && stage.fact.value.count
            ? `${stage.fact.value.count.toLocaleString('en')} recorded sightings. ` : ''}
          {stage.fact.value.shape === 'point' && stage.fact.value.name && `${stage.fact.value.name}. `}
          {open !== 'stage' ? 'Look at the map to raise it.' : stage.fact.value.shape === 'places' ? 'Gaps can mean nobody was looking.' : ''}
        </p>
      )}
    </div>
    {name && mine && !look.shown && open !== 'stage' && <Hold rect={frame.object} points={subject.outline.points} looked={focus === OBJECT} offered={offered?.for === OBJECT} accent={subject.accent} />}
    {offered && <Offer offered={offered} open={open} taken={taken} viewWidth={view.w} accent={subject.accent} />}
    <Views look={look} open={open} />
    <Apis look={look} open={open === 'apis'} />
    {name && <Notes estimates={facts.some((f) => !f.source)} colours={scene === 'studio' ? palette?.detail : undefined} />}
    </>
  )
}

/** How much more or less width somebody gives a widget. */
const ROOM = { small: 0.78, normal: 1, large: 1.22 }

const unplaced = (fact: Fact): Fact =>
  fact.value.shape === 'parts' ? { ...fact, value: { shape: 'list', items: fact.value.parts.map(({ name }) => ({ name })) } } : fact

/** Said once for the whole page, so that no fact has to spend room on it. */
const Notes = ({ estimates, colours }: { estimates: boolean; colours?: string }) => {
  const said = [estimates && 'est. means estimated. The AI model behind it can make mistakes.', colours && /^(From|Corrected)/.test(colours) && `Colours: ${colours[0].toLowerCase()}${colours.slice(1)}`].filter(Boolean).join(' ')
  return said ? <p className="notes" title={said}>{said}</p> : null
}

/** On a phone there is no room to set text around the object, so scenes fall back to plain. */
const frameScene = (scene: Scene, view: Size): Scene => (view.w < 820 ? 'plain' : scene)

const at = (p: Placement | undefined, width: number): CSSProperties =>
  p ? { width, transform: `translate(${p.x}px, ${p.y}px)` } : { width, visibility: 'hidden' }

const Label = ({ ranked: { fact } }: { ranked: Ranked }) => (
  <h3>{fact.label}{!fact.source && fact.seen?.concluded !== false && <abbr title="Estimated by the AI"> est.</abbr>}</h3>
)

/** The terms and the day, because both decide whether it can be relied on and reused. */
const provenance = ({ source, retrieved }: Fact) =>
  [SOURCES[source!.name]?.licence, retrieved && new Date(retrieved).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).map((s) => `, ${s}`).join('')

function More({ ranked: { fact } }: { ranked: Ranked }) {
  if (!fact.detail && !footnote(fact) && !fact.source && !fact.disputed) return null
  return (
    <div className="more">
      {fact.detail && <p>{fact.detail}</p>}
      {footnote(fact) && <p>{footnote(fact)}</p>}
      {fact.disputed && <p className="disputed">Sources disagree. {fact.disputed}</p>}
      {fact.source && (
        <p className="provenance">{fact.source.url ? <a href={fact.source.url} target="_blank" rel="noreferrer">{fact.source.name}</a> : fact.source.name}{provenance(fact)}</p>
      )}
    </div>
  )
}

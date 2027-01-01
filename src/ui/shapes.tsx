import { type ReactNode, useState } from 'react'
import type { CategoryId, Fact, Figure, Moment, Peer, Shape, Value } from '../../shared/types.ts'
import { comparable } from '../../shared/units.ts'
import type { Tier } from '../intel/compose.ts'
import { amount } from './format.ts'
import type { Subject } from '../vision/subject.ts'
import { asHeavyAs, Bars, Figures, Molecule, Moments, Relations, Shares } from './figures.tsx'
import { Film, FILM } from './Film.tsx'
import { Size } from './Size.tsx'
import { Sounds } from './Sounds.tsx'
import { Songs } from './stages/Listen.tsx'
import { PeerPicture } from './stages/Shelf.tsx'

interface Props<S extends Shape> {
  value: Extract<Value, { shape: S }>
  fact: Fact
  tier: Tier
  /** The viewer's own picture. */
  subject: Subject
  category: CategoryId
  /** The shape of its kind, when the picture does not show all of it. */
  figure: Figure | null
  /** What is being looked at, for values with parts of their own to look at. */
  open: string | null
}

/** Longer text is set smaller, so any value fits the place its importance earned. */
const sizeFor = (length: number, tier: Tier) => {
  const step = length <= 14 ? 0 : length <= 40 ? 1 : length <= 90 ? 2 : 3
  return `t${Math.min(4, step + (tier === 'lead' ? 0 : 1))}`
}

function Quantity({ value, tier }: Props<'quantity'>) {
  const { figure, unit } = amount(value.amount, value.unit)
  return <p className={`figure ${tier}`}>{figure}{unit && <span className="unit"> {unit}</span>}</p>
}

function Range({ value, tier }: Props<'range'>) {
  const low = amount(value.low, value.unit)
  const high = amount(value.high, value.unit)
  return (
    <p className={`figure ${tier}`}>
      {low.figure}<span className="unit"> to </span>{high.figure}{high.unit && <span className="unit"> {high.unit}</span>}
    </p>
  )
}

const TONES = ['good', 'warning', 'serious', 'critical']

function Level({ value: { steps, at, tone, note }, tier }: Props<'level'>) {
  const letters = steps.every((s) => s.length === 1)
  const severity = tone === 'status' ? TONES[Math.floor((at / (steps.length - 1)) * 3)] : 'plain'
  return (
    <div className={`level ${severity}`}>
      {!letters && <p className={sizeFor(steps[at].length, tier)}>{steps[at]}</p>}
      <ol className={letters ? 'letters' : 'ticks'} aria-label={`${steps[at]}, step ${at + 1} of ${steps.length}`}>
        {steps.map((s, i) => <li key={s} className={i === at ? 'at' : ''}>{letters && s}</li>)}
      </ol>
      {note && <p className="note">{note}</p>}
    </div>
  )
}

/** As many names as the eye takes in at once. The others are told when somebody looks. */
const NAMES = 3

function List({ value: { items: all }, fact, tier }: Props<'list'>) {
  const items = all.slice(0, NAMES)
  // Two stated shares are enough to show what is much and what is little.
  if (items.filter((i) => i.share).length > 1) return <Shares items={items} />
  // Ingredients are listed by weight, so the order itself is worth showing as size.
  const ranked = fact.topic === 'ingredients' || items.some((i) => i.share)
  return (
    <ul className={ranked ? 'list ranked' : `list ${tier === 'lead' ? 't2' : 't3'}`}>
      {items.map((item, i) => (
        <li key={item.name} style={ranked ? { fontSize: `${Math.max(15, 27 - i * 3)}px` } : undefined}>
          {item.name}{item.share && <span className="unit"> {item.share}%</span>}
        </li>
      ))}
    </ul>
  )
}

const Sequence = ({ value, fact }: Props<'sequence'>) => (
  <ol className={fact.topic === 'lineage' ? 'chain' : 'steps'}>{value.items.map((item) => <li key={item}>{item}</li>)}</ol>
)

const Text = ({ value, tier }: Props<'text'>) => <p className={sizeFor(value.text.length, tier)}>{value.text}</p>

function Media({ value }: Props<'media'>) {
  const [broken, setBroken] = useState<string[]>([])
  const images = value.images.filter((i) => !broken.includes(i.src))
  if (!images.length) return <p className="t3">No pictures available offline</p>
  return (
    <div className="media">
      {images.map((i) => (
        <a key={i.src} href={i.href} target="_blank" rel="noreferrer">
          <img src={i.src} alt="" loading="lazy" onError={() => setBroken((b) => [...b, i.src])} />
        </a>
      ))}
    </div>
  )
}

/** Compact forms, used when another scene has the stage. */
const Parts = ({ value }: Props<'parts'>) => <ul className="list t3">{value.parts.slice(0, NAMES).map((p) => <li key={p.name}>{p.name}</li>)}</ul>
const Places = ({ value }: Props<'places'>) => <p className="t2">Recorded {value.count ? `${value.count.toLocaleString('en')} times` : 'worldwide'}</p>
const Peers = ({ value, open }: Props<'peers'>) => (
  <div className="neighbours">
    {value.peers.slice(0, 3).map((p) => <Neighbour key={p.name} peer={p} on={open === `peer:${p.name}`} />)}
  </div>
)

/** Big enough to be found by eye. Keep looking and it becomes the subject. */
const Neighbour = ({ peer, on }: { peer: Peer; on: boolean }) => (
  <button type="button" className={`neighbour ${on ? 'on' : ''}`} data-fact={`peer:${peer.name}`} aria-label={`Look at ${peer.name} instead`}>
    <span className="stand"><PeerPicture peer={peer} /></span>
    <span className="commit" />
    <span className="peer-name">{peer.name}</span>
  </button>
)

const Palette = ({ value, open }: Props<'palette'>) => (
  <ul className="palette">
    {value.colours.map((c) => <li key={c.hex} data-fact={`colour:${c.hex}`} tabIndex={0} className={open === `colour:${c.hex}` ? 'on' : ''} style={{ background: c.hex }} aria-label={c.hex} />)}
  </ul>
)

/** Compact form, for modes that are not built around listening. */
const Tracks = ({ value, open }: Props<'tracks'>) => <Songs tracks={value.tracks} open={open} most={3} />

/** When everything is estimated, the label already says so. */
export const mixedIn = (moments: Moment[]) => moments.some((m) => m.source)

/** The registry. The shape of a value decides how it looks; no category is mentioned here. */
const REGISTRY: { [S in Shape]: (props: Props<S>) => ReactNode } = {
  quantity: Quantity, range: Range, level: Level, list: List, sequence: Sequence, text: Text,
  size: ({ value, subject, category, figure }) => {
    const { box } = subject.outline
    const aspect = (box.w * subject.frame.w) / (box.h * subject.frame.h)
    return <Size value={value} category={category} outline={subject.outline} complete={subject.complete} aspect={aspect} figure={figure} />
  },
  media: Media,
  timeline: ({ value }) => <Moments moments={value.moments} mixed={mixedIn(value.moments)} />,
  relations: ({ value, open }) => <Relations items={value.items} open={open} most={3} />,
  point: ({ value }) => <p className="t2">{value.name ?? `${value.lat.toFixed(3)}, ${value.lon.toFixed(3)}`}</p>,
  recordings: ({ value, open }) => <Sounds sounds={value.sounds.slice(0, 1)} open={open} />,
  video: Film,
  molecule: ({ value }) => <Molecule value={value} />,
  bars: ({ value }) => <Bars bars={value.bars} />,
  figures: Figures,
  parts: Parts, places: Places, peers: Peers, palette: Palette, tracks: Tracks,
}

export function FactValue(props: Omit<Props<Shape>, 'value'>) {
  const Component = REGISTRY[props.fact.value.shape] as (p: Props<Shape>) => ReactNode
  return <Component {...props} value={props.fact.value} />
}

/** Whether something being looked at is inside this fact, which then stays open and lit. */
export function holds({ value }: Fact, id: string): boolean {
  switch (value.shape) {
    case 'peers': return value.peers.some((p) => id === `peer:${p.name}`)
    case 'tracks': return value.tracks.some((t) => id === `track:${t.name}`)
    case 'recordings': return value.sounds.some((s) => id === `track:${s.name}`)
    case 'relations': return value.items.some((i) => id === `name:${i.name}`)
    case 'palette': return value.colours.some((c) => id === `colour:${c.hex}`)
    case 'video': return id === FILM
    default: return false
  }
}

const toKilos = (n: number, unit: string) => {
  const { kind, amount } = comparable(n, unit)
  return kind === 'mass' ? amount : null
}

/** What a value adds once it is being read. Kept apart so that opening a fact never resizes the fact itself. */
export function footnote({ topic, value }: Fact): string | null {
  if (topic === 'weight') {
    const kg = value.shape === 'quantity' ? toKilos(value.amount, value.unit) : value.shape === 'range' ? toKilos((value.low + value.high) / 2, value.unit) : null
    return kg ? asHeavyAs(kg) : null
  }
  if (value.shape === 'list' && value.items.length > NAMES) return `Also ${value.items.slice(NAMES).map((i) => i.name).join(', ')}.`
  if (value.shape === 'recordings') return value.sounds[0].credit
  if (value.shape === 'video') return `Film: ${value.credit}`
  if (value.shape === 'level' && value.steps[0].length > 1 && value.steps.length > 3) return `On a scale from ${value.steps[0].toLowerCase()} to ${value.steps.at(-1)!.toLowerCase()}.`
  if (value.shape === 'peers') return credits(value.peers)
  if (value.shape === 'media') return [...new Set(value.images.map((i) => i.credit.replace(/, uploaded by.*/, '')))].join('; ')
  return null
}

/** Pictures borrowed from open collections have to name who made them. */
export const credits = (peers: Peer[]) => {
  const named = peers.filter((p) => p.image && p.credit)
  return named.length ? `Pictures: ${named.map((p) => `${p.name} by ${p.credit}`).join('; ')}` : null
}

export const prefersRight = ({ topic, value }: Fact) =>
  (value.shape === 'text' && value.text.length > 60) || value.shape === 'media' || (value.shape === 'sequence' && topic !== 'lineage') || ['timeline', 'relations', 'bars', 'recordings', 'video'].includes(value.shape)

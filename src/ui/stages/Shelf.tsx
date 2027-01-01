import { useState } from 'react'
import type { Peer, PeerAxis } from '../../../shared/types.ts'
import { type Frame, GAP, MARGIN } from '../layout.ts'
import { amount, inline } from '../format.ts'

export interface Lineup { before: Peer[]; after: Peer[]; rank: number }

/** Orders peers by the shared measure, so the object's place in the row means something. */
export function lineUp(peers: Peer[], self: number | undefined, axis: PeerAxis | undefined, space: number): Lineup {
  const fit = Math.max(2, Math.min(peers.length, Math.floor(space / SLOT)))
  const shown = peers.slice(0, fit)
  if (!axis || self === undefined) {
    const half = Math.ceil(shown.length / 2)
    return { before: shown.slice(0, half), after: shown.slice(half), rank: 0.5 }
  }
  const sorted = [...shown].sort((a, b) => (a.value ?? 0) - (b.value ?? 0))
  const before = sorted.filter((p) => (p.value ?? 0) <= self)
  return { before, after: sorted.slice(before.length), rank: before.length / sorted.length }
}

export const SLOT = 118

interface Props {
  lineup: Lineup
  axis?: PeerAxis
  self?: number
  frame: Frame
  viewWidth: number
  open: string | null
}

/** The object among what you might choose instead. Keep looking at one and it becomes the subject. */
export function Shelf({ lineup: { before, after }, axis, self, frame, viewWidth, open }: Props) {
  const { object } = frame
  const base = object.y + object.h
  const place = (count: number, from: number, to: number) => {
    const step = Math.min(SLOT + 26, (to - from) / count)
    return (i: number) => ({ x: from + step * (i + 0.5), w: Math.min(step - 14, SLOT) })
  }
  const right = object.x + object.w + GAP * 0.6
  const leftRoom = object.x - GAP * 0.6 - MARGIN
  const leftStep = before.length ? Math.min(SLOT + 26, leftRoom / before.length) : 0
  const leftAt = place(before.length, object.x - GAP * 0.6 - leftStep * before.length, object.x - GAP * 0.6)
  const rightAt = place(after.length, right, viewWidth - MARGIN)
  const slots = [...before.map((p, i) => ({ p, ...leftAt(i) })), ...after.map((p, i) => ({ p, ...rightAt(i) }))]
  return (
    <div className="shelf" style={{ '--base': `${base}px` } as React.CSSProperties}>
      <div className="board" />
      {self !== undefined && axis && (
        <p className="own" style={{ transform: `translate(${object.x + object.w / 2}px, ${base + 14}px) translateX(-50%)` }}>
          <strong>{inline(self, axis.unit)}</strong> {axis.label}{axis.unit === 'g' && ' per 100 g'}
        </p>
      )}
      {slots.map(({ p, x, w }, i) => (
        <PeerView key={p.name} peer={p} index={i} x={x} w={w} base={base} axis={axis} self={self} on={open === `peer:${p.name}`} off={!!open && open !== `peer:${p.name}`} />
      ))}
    </div>
  )
}

/** Its first letter until the picture has arrived, and for good when there is none. */
export function PeerPicture({ peer }: { peer: Peer }) {
  const [loaded, setLoaded] = useState<string | null>(null)
  const ready = !!peer.image && loaded === peer.image
  return (
    <>
      {!ready && <span className="blank">{peer.name[0]}</span>}
      {peer.image && <img src={peer.image} alt="" hidden={!ready} onLoad={() => setLoaded(peer.image!)} referrerPolicy="no-referrer" />}
    </>
  )
}

interface PeerProps { peer: Peer; index: number; x: number; w: number; base: number; axis?: PeerAxis; self?: number; on: boolean; off: boolean }

function PeerView({ peer, index, x, w, base, axis, self, on, off }: PeerProps) {
  const gap = axis && self !== undefined && peer.value !== undefined ? peer.value - self : null
  const better = gap !== null && Math.abs(gap) > self! * 0.02 && (axis!.better === 'low' ? gap < 0 : gap > 0)
  return (
    <button type="button" className={`peer ${on ? 'on' : off ? 'off' : ''}`} data-fact={`peer:${peer.name}`}
      style={{ width: w, transform: `translate(${x - w / 2}px, ${base}px)`, '--i': index } as React.CSSProperties}
      aria-label={`Look at ${peer.name} instead`}>
      <span className="stand">
        <PeerPicture peer={peer} />
      </span>
      <span className="caption">
        {peer.value !== undefined && axis && (
          <strong className={better ? 'better' : ''}>
            {amount(peer.value, axis.unit).figure}{amount(peer.value, axis.unit).unit && ` ${axis.unit}`}
          </strong>
        )}
        {better && <em>{Math.round((Math.abs(gap!) / self!) * 100)}% {gap! < 0 ? 'less' : 'more'}</em>}
        <span className="peer-name">{peer.name}</span>
        {on && peer.credit && <span className="peer-credit">Picture: {peer.credit}</span>}
      </span>
      <span className="commit" />
    </button>
  )
}

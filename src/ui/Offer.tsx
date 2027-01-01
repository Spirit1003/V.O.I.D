import type { CSSProperties } from 'react'
import { pathFrom } from '../vision/outline.ts'
import type { Point, Rect } from '../world/mapping.ts'

/** The object itself, as something to look at. */
export const OBJECT = 'object'
export const isColour = (id: string) => id.startsWith('colour:')
export const isTake = (id: string) => id.startsWith('take:')

/** What stayed interesting for so long that it can be taken along. */
export interface Offered { for: string; at: Rect }
/** What came of a choice. Shown on the button itself for as long as it is looked at. */
export interface Taken { id: string; said: string }

/**
 * Lies over the object in exactly its shape, so that text beside it stays free. While it is looked at, the
 * outline draws itself, as it did when the object was chosen, and closes when there is something to take.
 */
export function Hold({ rect, points, looked, offered, accent }: { rect: Rect; points: Point[]; looked: boolean; offered: boolean; accent: string }) {
  const shape = points.map((p) => `${(p.x * 100).toFixed(1)}% ${(p.y * 100).toFixed(1)}%`).join(',')
  return (
    <>
      <svg className={`hold-outline ${looked ? 'on' : ''}`} style={{ '--accent': accent } as CSSProperties} aria-hidden="true"><path d={pathFrom(points, rect)} pathLength={1} /></svg>
      {looked && !offered && <p className="hold-hint" style={{ left: rect.x + rect.w / 2, top: rect.y + rect.h - 12 }}>Keep looking to copy or save</p>}
      <button type="button" className="hold-object" data-fact={OBJECT} aria-label="Take the picture along"
    style={{ transform: `translate(${rect.x}px, ${rect.y}px)`, width: rect.w, height: rect.h, clipPath: `polygon(${shape})` }} />
    </>
  )
}

const HALF = 130

/** Appears only after a long look, and goes when the gaze does. */
export function Offer({ offered: { for: id, at }, open, taken, viewWidth, accent }: { offered: Offered; open: string | null; taken: Taken | null; viewWidth: number; accent: string }) {
  const colour = isColour(id)
  const choices = colour ? [['take:colour', `Copy ${id.slice(7)}`], ['take:colours', 'Copy all']] : [['take:copy', 'Copy'], ['take:save', 'Save']]
  const x = Math.min(viewWidth - HALF, Math.max(HALF, at.x + at.w / 2))
  // The empty part belongs to the thing itself, so that the way to a button never leads through nothing.
  const style: CSSProperties = colour
    ? { left: x, top: at.y + 2, paddingBottom: 12 }
    : { left: x, top: at.y + at.h - 12, paddingTop: at.h * 0.45 }
  return (
    <div className="offer" data-fact={id} role="group" aria-label={colour ? 'Take the colours along' : 'Take the picture along'} style={{ ...style, '--accent': accent } as CSSProperties}>
      {choices.map(([take, label]) => <Choice key={take} id={take} label={label} open={open} taken={taken} />)}
    </div>
  )
}

/** Looked at for a moment, it does what it says. */
export function Choice({ id, label, open, taken, playing, ending }: { id: string; label: string; open: string | null; taken: Taken | null; playing?: boolean; ending?: boolean }) {
  return (
    <button type="button" className={`choice ${open === id ? 'on' : ''} ${playing ? 'playing' : ''} ${ending ? 'ending' : ''}`} data-fact={id}>
      <span aria-live="polite">{taken?.id === id ? taken.said : label}</span>
      <i className="press" />
    </button>
  )
}

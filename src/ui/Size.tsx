import { useLayoutEffect, useRef, useState } from 'react'
import type { CategoryId, Figure } from '../../shared/types.ts'
import { type Outline, pathFrom } from '../vision/outline.ts'
import type { Rect } from '../world/mapping.ts'
import { metres } from './format.ts'

/** A person, 1.7 m tall, drawn in a 34 by 100 box. */
const PERSON = 'M17 0a8 8 0 1 1 0 16a8 8 0 0 1 0-16M10 19h14c5 0 8 3 8 8v24c0 4-6 4-6 0V31h-1v65c0 5-7 5-7 0V59h-2v37c0 5-7 5-7 0V31H8v20c0 4-6 4-6 0V27c0-5 3-8 8-8Z'
const ADULT = { h: 1.7, w: 0.58, name: 'an adult of 1.7 m' }
/** For what an adult would be a dot beside. */
const BUS = { h: 4.4, w: 8.4, name: 'a double-decker bus' }
const STATUE = { h: 93, w: 26, name: 'the Statue of Liberty' }
const BUS_SHAPE = 'M4 0H96a4 4 0 0 1 4 4V86H91a9 9 0 0 1-18 0H28a9 9 0 0 1-18 0H0V4a4 4 0 0 1 4-4M6 9V31H94V9ZM6 45V65H94V45Z'
const STATUE_SHAPE = 'M4 100V74H10L13 50H15L16.5 24C15 21 14 17 14.5 14L7 4 5.500 4.500 4 1 7.500 0 9 3 16 11.500 17 9.500H19.500L21 13C22.500 15 23 20 22 24L25 50H27L28 74H28.500V100Z'
const CARD = { h: 0.054, w: 0.0856, name: 'a bank card' }

export type Form = { by: 'outline' | 'figure' | 'box' | 'person'; aspect: number }

/**
 * Which shape stands for the thing. The viewer's own outline is best, but only when it shows all of the thing:
 * a face is not a shape 1.8 m tall. Then comes a drawing of its kind, and at last a box of the right size.
 */
export function formFor(category: CategoryId, complete: boolean, aspect: number, figure: number | null, value: { metres: number; axis: 'height' | 'length'; across?: number }): Form {
  if (category === 'person') return { by: 'person', aspect: 0.34 }
  if (complete) return { by: 'outline', aspect }
  if (figure) return { by: 'figure', aspect: figure }
  const across = value.across ?? value.metres * 0.6
  return { by: 'box', aspect: Math.min(6, Math.max(0.12, value.axis === 'height' ? across / value.metres : value.metres / across)) }
}

interface Props {
  value: { metres: number; axis: 'height' | 'length'; across?: number }
  category: CategoryId
  /** Of the viewer's own picture. */
  outline: Outline
  complete: boolean
  aspect: number
  figure: Figure | null
}

/** The thing to scale, next to something everybody knows the size of. */
export function Size({ value, category, outline, complete, aspect, figure }: Props) {
  const drawing = useRef<SVGGElement>(null)
  const [box, setBox] = useState<Rect | null>(null)
  // Drawings come with empty margins, so their real extent has to be measured.
  useLayoutEffect(() => {
    const b = drawing.current?.getBBox()
    setBox(b && b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null)
  }, [figure])
  const form = formFor(category, complete, aspect, figure && box ? box.w / box.h : null, value)
  const height = value.axis === 'height' ? value.metres : value.metres / form.aspect
  const largest = Math.max(height, height * form.aspect)
  const other = largest > 120 ? STATUE : largest > 14 ? BUS : height >= 0.3 || height * form.aspect >= 0.5 ? ADULT : CARD
  const scale = Math.min(92 / Math.max(height, other.h), 190 / (height * form.aspect + other.w))
  const [ow, oh] = [height * form.aspect * scale, height * scale]
  const [rw, rh] = [other.w * scale, other.h * scale]
  const tall = Math.max(oh, rh)
  const [x, y] = [rw + 14, tall - oh]
  // A hint of depth, so that a plain rectangle reads as a box.
  const d = Math.min(ow, oh) * 0.16
  return (
    <div className="size" data-form={form.by}>
      <p className="figure support">{metres(value.metres)}{(other === BUS || other === STATUE) && <span className="beside">beside {other.name}</span>}</p>
      <svg width={x + ow + 1} height={tall + 1} role="img" aria-label={`Shown to scale beside ${other.name}`}>
        {other === ADULT
          ? <path className="reference" d={PERSON} transform={`translate(0 ${tall - rh}) scale(${rh / 100})`} />
          : other === BUS ? <path className="reference" fillRule="evenodd" d={BUS_SHAPE} transform={`translate(0 ${tall - rh}) scale(${rw / 100} ${rh / 95})`} />
          : other === STATUE ? <path className="reference" d={STATUE_SHAPE} transform={`translate(0 ${tall - rh}) scale(${rh / 100})`} />
          : <rect className="reference" y={tall - rh} width={rw} height={rh} rx={rh * 0.06} />}
        {form.by === 'person' && <path className="object" d={PERSON} transform={`translate(${x} ${y}) scale(${oh / 100})`} />}
        {form.by === 'outline' && <path className="object" d={pathFrom(outline.points, { x, y, w: ow, h: oh })} />}
        {form.by === 'box' && (
          <g className="object">
            <path d={`M${x} ${y + d}H${x + ow - d}V${y + oh}H${x}Z`} />
            <path opacity=".72" d={`M${x} ${y + d}L${x + d} ${y}H${x + ow}L${x + ow - d} ${y + d}Z`} />
            <path opacity=".5" d={`M${x + ow - d} ${y + d}L${x + ow} ${y}V${y + oh - d}L${x + ow - d} ${y + oh}Z`} />
          </g>
        )}
        {figure && (
          <g className="object" visibility={form.by === 'figure' ? undefined : 'hidden'}
            transform={form.by === 'figure' && box ? `translate(${x} ${y}) scale(${ow / box.w} ${oh / box.h}) translate(${-box.x} ${-box.y})` : undefined}>
            <g ref={drawing}><g transform={figure.transform}>{figure.paths.map((p) => <path key={p.slice(0, 60)} d={p} />)}</g></g>
          </g>
        )}
      </svg>
    </div>
  )
}

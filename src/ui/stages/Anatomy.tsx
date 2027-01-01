import { useLayoutEffect, useRef, useState } from 'react'
import type { Part } from '../../../shared/types.ts'
import { edgeAt, type Frame, GAP, MARGIN, type Shape, spread } from '../layout.ts'
import type { Rect } from '../../world/mapping.ts'

interface Props {
  parts: Part[]
  frame: Frame
  shape: Shape
  /** The object's box within its original frame, to place part positions on it. */
  box: Rect
  viewWidth: number
  open: string | null
}

const onObject = (v: number, start: number, size: number) => Math.min(0.98, Math.max(0.02, (v - start) / size))

/** Labels tied to places on the object. The only scene that draws lines, because here each line answers "which bit?". */
export function Anatomy({ parts, frame, shape, box, viewWidth, open }: Props) {
  const list = useRef<HTMLOListElement>(null)
  const [heights, setHeights] = useState<number[]>([])
  const placed = parts
    .map((part, i) => ({
      part, id: `part:${i}`,
      px: frame.object.x + onObject(part.x, box.x, box.w) * frame.object.w,
      py: frame.object.y + onObject(part.y, box.y, box.h) * frame.object.h,
    }))
    .sort((a, b) => a.py - b.py)

  const edge = edgeAt(frame, shape, frame.object.y, frame.object.y + frame.object.h, 'right')
  const x = edge + GAP + 34
  const width = Math.min(300, viewWidth - x - MARGIN)
  const ys = heights.length === placed.length ? spread(placed.map((p) => p.py), heights, frame.top, frame.bottom) : placed.map((p) => p.py)

  useLayoutEffect(() => {
    const next = [...(list.current?.children ?? [])].map((el) => (el as HTMLElement).offsetHeight)
    if (next.join() !== heights.join()) setHeights(next)
  })

  return (
    <>
      <svg className="leaders" aria-hidden="true">
        {placed.map(({ id, px, py }, i) => {
          const y = ys[i] + 11
          return (
            <g key={id} className={open === id ? 'on' : open ? 'off' : ''} style={{ '--i': i } as React.CSSProperties}>
              <path d={`M${px} ${py}L${edge + GAP * 0.45} ${y}H${x - 12}`} />
              <circle cx={px} cy={py} r={open === id ? 7 : 4} />
            </g>
          )
        })}
      </svg>
      <ol className="parts" ref={list}>
        {placed.map(({ part, id }, i) => (
          <li key={id} data-fact={id} tabIndex={0} className={open === id ? 'on' : open ? 'off' : ''}
            style={{ transform: `translate(${x}px, ${ys[i]}px)`, width, '--i': i } as React.CSSProperties}>
            <strong>{part.name}</strong>
            {open === id && <span>{part.role}</span>}
          </li>
        ))}
      </ol>
    </>
  )
}

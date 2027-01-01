import type { CSSProperties } from 'react'
import type { Moment } from '../../../shared/types.ts'
import { Est } from '../figures.tsx'
import { type Frame, MARGIN } from '../layout.ts'

/** Labels stay in order and never touch, each as near to its year as it can be. */
export function along(targets: number[], width: number, left: number, right: number): number[] {
  const xs = targets.map((t) => t - width / 2)
  for (let i = 0; i < xs.length; i++) xs[i] = Math.max(xs[i], i ? xs[i - 1] + width : left)
  for (let i = xs.length - 1; i >= 0; i--) xs[i] = Math.min(xs[i], i === xs.length - 1 ? right - width : xs[i + 1] - width)
  return xs.map(Math.round)
}

interface Props { moments: Moment[]; mixed: boolean; frame: Frame; viewWidth: number; open: string | null }

/** The object stands on its own past. Distances on the line are real, from the first year to today. */
export function Timeline({ moments, mixed, frame: { object }, viewWidth, open }: Props) {
  const base = object.y + object.h
  const [left, right] = [MARGIN, viewWidth - MARGIN]
  const now = new Date().getFullYear()
  const first = moments[0].year
  // A little line before the first year, so that it does not start in a corner.
  const x = (year: number) => left + 40 + ((year - first) / Math.max(1, now - first)) * (right - left - 110)
  const width = Math.min(230, (right - left) / moments.length)
  const labels = along(moments.map((m) => x(m.year)), width, left, right)
  return (
    <div className="years" style={{ '--base': `${base}px` } as CSSProperties}>
      <div className="board" />
      <span className="today" style={{ transform: `translate(${right - 44}px, ${base - 24}px)` }}>Today</span>
      <svg className="ticks-of-time" aria-hidden="true">
        {moments.map((m, i) => (
          <g key={m.year} className={open === `moment:${m.year}` ? 'on' : ''}>
            <path d={`M${x(m.year)} ${base + 1}L${labels[i] + 10} ${base + 20}`} />
            <circle cx={x(m.year)} cy={base + 1} r={open === `moment:${m.year}` ? 8 : 5.5} />
          </g>
        ))}
      </svg>
      <ol>
        {moments.map((m, i) => {
          const id = `moment:${m.year}`
          return (
            <li key={m.year} data-fact={id} tabIndex={0} className={open === id ? 'on' : open ? 'off' : ''}
              style={{ width: width - 14, transform: `translate(${labels[i] + 4}px, ${base + 20}px)`, '--i': i } as CSSProperties}>
              <strong>{m.year}</strong>
              <span>{m.text}{mixed && !m.source && <Est />}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

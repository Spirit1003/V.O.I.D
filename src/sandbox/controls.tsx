import { type ReactNode, useId } from 'react'
import { SEMANTIC_TYPES, SEMANTICS } from '../../shared/semantics.ts'
import type { Archetype } from '../intel/archetypes.ts'

interface DialProps { label: string; hint?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; disabled?: boolean; children?: ReactNode }

/** One number, by hand or by keyboard. */
export function Dial({ label, hint, value, onChange, min = 0, max = 1, disabled, children }: DialProps) {
  const id = useId()
  const set = (text: string) => {
    const v = Number(text)
    if (text !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)))
  }
  return (
    <div className="dial" title={hint}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={0.01} value={value} disabled={disabled} onChange={(e) => set(e.target.value)} />
      <input type="number" min={min} max={max} step={0.05} value={Number(value.toFixed(2))} disabled={disabled} aria-label={`${label}, as a number`} onChange={(e) => set(e.target.value)} />
      {children}
    </div>
  )
}

const [R, CX, CY] = [92, 170, 122]
const corner = (i: number, r: number) => {
  const a = (i / SEMANTIC_TYPES.length) * Math.PI * 2 - Math.PI / 2
  return { x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r }
}
const shape = (a: Archetype) => `M${SEMANTIC_TYPES.map((t, i) => { const p = corner(i, 6 + a.types[t] * (R - 6)); return `${p.x.toFixed(1)} ${p.y.toFixed(1)}` }).join('L')}Z`

/** What somebody cares about, at a glance. The sliders below have the exact numbers. */
export function Radar({ archetype, other }: { archetype: Archetype; other?: Archetype }) {
  return (
    <figure className="radar">
      <svg viewBox="0 0 340 246" role="img" aria-label={`Interests of ${archetype.name}${other ? ` and ${other.name}` : ''}`}>
        {[0.5, 1].map((r) => <circle key={r} cx={CX} cy={CY} r={r * R} />)}
        {SEMANTIC_TYPES.map((t, i) => { const p = corner(i, R); return <line key={t} x1={CX} y1={CY} x2={p.x} y2={p.y} /> })}
        {other && <path className="other" d={shape(other)} />}
        <path className="mine" d={shape(archetype)} />
        {SEMANTIC_TYPES.map((t, i) => {
          const p = corner(i, R + 11)
          return (
            <g key={t}>
              <circle className="point" {...{ cx: corner(i, 6 + archetype.types[t] * (R - 6)).x, cy: corner(i, 6 + archetype.types[t] * (R - 6)).y }} r="3"><title>{`${SEMANTICS[t]}: ${archetype.types[t].toFixed(2)}`}</title></circle>
              <text x={p.x} y={p.y} textAnchor={Math.abs(p.x - CX) < 12 ? 'middle' : p.x > CX ? 'start' : 'end'} dominantBaseline="middle">{SHORT[t]}</text>
            </g>
          )
        })}
      </svg>
      {other && <figcaption><i className="mine" />{archetype.name}<i className="other" />{other.name}</figcaption>}
    </figure>
  )
}

const SHORT: Record<(typeof SEMANTIC_TYPES)[number], string> = {
  identity: 'Identity', measurement: 'Measures', geolocation: 'Places', time: 'History', composition: 'Made of', relationship: 'People', price: 'Worth', rating: 'Grades',
  'media.audio': 'Sound', 'media.image': 'Pictures', 'media.video': 'Film', instruction: 'How to', safety: 'Safety', insight: 'Stories',
}

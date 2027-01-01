import type { CSSProperties } from 'react'
import type { Atom, Measured, Moment, Relation, Value } from '../../shared/types.ts'
import { amount } from './format.ts'

/** Wide enough for a name and its connection, whatever the block. */
const ROW = 42

/** Lines from one point to everybody behind it. Keep looking at a name and it becomes the subject. */
export function Relations({ items, open, most }: { items: Relation[]; open: string | null; most: number }) {
  const shown = items.slice(0, most)
  const middle = (shown.length * ROW) / 2
  return (
    <div className="relations" style={{ height: shown.length * ROW }}>
      <svg width="44" height={shown.length * ROW} aria-hidden="true">
        {shown.map((r, i) => {
          const y = i * ROW + ROW / 2
          return <path key={r.name} className={open === `name:${r.name}` ? 'on' : ''} d={`M5 ${middle}C28 ${middle} 16 ${y} 42 ${y}`} />
        })}
        <circle cx="5" cy={middle} r="5" />
      </svg>
      <ul>
        {shown.map((r) => (
          <li key={r.name}>
            <button type="button" data-fact={`name:${r.name}`} className={open === `name:${r.name}` ? 'on' : ''} aria-label={`Look at ${r.name} instead`}>
              <strong>{r.name}</strong><span>{r.how}</span><i className="press" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const Est = () => <abbr title="Estimated by the AI"> est.</abbr>

/** Compact form of the timeline, for pages built on something else. `mixed`: only some of it is estimated. */
export function Moments({ moments, mixed }: { moments: Moment[]; mixed: boolean }) {
  return (
    <ol className="moments">
      {moments.map((m) => <li key={m.year}><strong>{m.year}</strong><span>{m.text}{mixed && !m.source && <Est />}</span></li>)}
    </ol>
  )
}

const LETTER = 0.42

/** Drawn as chemists do: every corner without a letter is carbon. */
export function Molecule({ value: { atoms, bonds, formula }, width = 280, height = 170 }: { value: Extract<Value, { shape: 'molecule' }>; width?: number; height?: number }) {
  const [xs, ys] = [atoms.map((a) => a.x), atoms.map((a) => a.y)]
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0]
  // Small molecules are not blown up: a bond looks the same length in all of them.
  const k = Math.min((width - 40) / Math.max(w, 0.1), (height - 30) / Math.max(h, 0.1), 40)
  const at = (a: Atom) => ({ x: 20 + (a.x - x0) * k, y: 15 + (a.y - y0) * k })
  const line = ([a, b, order]: [number, number, number]) => {
    const [p, q] = [at(atoms[a]), at(atoms[b])]
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1
    const [ux, uy] = [(q.x - p.x) / length, (q.y - p.y) / length]
    // Stops short of a letter instead of running through it.
    const gap = (i: number) => (atoms[i].symbol === 'C' ? 0 : Math.min(LETTER * k, 11))
    const offsets = order === 2 ? [-2.2, 2.2] : order === 3 ? [-3.6, 0, 3.6] : [0]
    return offsets.map((o) => `M${(p.x + ux * gap(a) - uy * o).toFixed(1)} ${(p.y + uy * gap(a) + ux * o).toFixed(1)}L${(q.x - ux * gap(b) - uy * o).toFixed(1)} ${(q.y - uy * gap(b) + ux * o).toFixed(1)}`).join('')
  }
  return (
    <div className="molecule">
      <svg width={w * k + 40} height={h * k + 30} role="img" aria-label={`Structure of ${formula}`}>
        <path d={bonds.map(line).join('')} />
        {atoms.map((a, i) => a.symbol !== 'C' && <text key={i} {...at(a)} style={{ fontSize: Math.min(15, Math.max(9, k * LETTER)) }}>{sub(a.symbol, true)}</text>)}
      </svg>
      <p className="t3">{sub(formula)}</p>
    </div>
  )
}

/** Numbers in a formula are set low. */
const sub = (formula: string, svg = false) =>
  formula.split(/(\d+)/).map((s, i) => (!/^\d+$/.test(s) ? s : svg ? <tspan key={i} dy="3" fontSize="75%">{s}</tspan> : <sub key={i}>{s}</sub>))

const verdict = ({ amount, low, high }: Measured) => (amount > high ? ['High', 'critical'] : amount > low ? ['Medium', 'warning'] : ['Low', 'good'])

/** All on one scale, out of a hundred, so that lengths can be compared. The word says how to judge each. */
export function Bars({ bars }: { bars: Measured[] }) {
  const longest = Math.max(20, ...bars.map((b) => b.amount))
  return (
    <ul className="bars">
      {bars.map((b) => {
        const [word, tone] = verdict(b)
        return (
          <li key={b.name} className={tone} title={`Low up to ${b.low} ${b.unit}, high above ${b.high} ${b.unit}`}>
            <span>{b.name}</span><strong>{b.amount} {b.unit}</strong><em>{word}</em>
            <i style={{ '--part': b.amount / longest } as CSSProperties} />
          </li>
        )
      })}
    </ul>
  )
}

/** Shares of a whole. One hue, because these are parts of one thing. What nobody stated stays empty. */
export function Shares({ items }: { items: { name: string; share?: number }[] }) {
  const known = items.filter((i) => i.share)
  const fade = (i: number) => 1 - (i / Math.max(1, known.length)) * 0.72
  return (
    <div className="shares">
      <div aria-hidden="true">{known.map((item, i) => <i key={item.name} style={{ flexGrow: item.share, opacity: fade(i) }} />)}
        <i className="rest" style={{ flexGrow: Math.max(0, 100 - known.reduce((s, x) => s + x.share!, 0)) }} /></div>
      <ul>{items.map((item) => <li key={item.name}>{!!item.share && <i style={{ opacity: fade(known.indexOf(item)) }} />}{item.name}{!!item.share && <span className="unit"> {item.share}%</span>}</li>)}</ul>
    </div>
  )
}

export function Figures({ value: { items } }: { value: Extract<Value, { shape: 'figures' }> }) {
  return (
    <dl className="figures">
      {items.map(({ topic, label, value }) => {
        const [low, high] = value.shape === 'range' ? [amount(value.low, value.unit), amount(value.high, value.unit)] : [amount(value.amount, value.unit), null]
        return <div key={topic}><dd>{low.figure}{high && <><span className="unit"> to </span>{high.figure}</>}<span className="unit"> {low.unit}</span></dd><dt>{label}</dt></div>
      })}
    </dl>
  )
}

/** A few things nearly everybody has lifted, or can picture. Rounded, because they vary too. */
const HEAVY: [number, string, string][] = [
  [0.005, 'sheet of paper', 'sheets of paper'], [0.2, 'phone', 'phones'], [1, 'litre of water', 'litres of water'], [10, 'full bucket of water', 'full buckets of water'],
  [70, 'adult', 'adults'], [1500, 'car', 'cars'], [180_000, 'blue whale', 'blue whales'],
]
export function asHeavyAs(kg: number): string | null {
  const like = [...HEAVY].reverse().find(([w]) => kg >= w * 0.9)
  if (!like) return null
  const times = kg / like[0]
  const count = times < 1.3 ? 1 : times < 10 ? Math.round(times) : Number(times.toPrecision(2))
  return `About as heavy as ${count === 1 ? `a ${like[1]}`.replace(/^a (?=a)/, 'an ') : `${count.toLocaleString('en')} ${like[2]}`}.`
}

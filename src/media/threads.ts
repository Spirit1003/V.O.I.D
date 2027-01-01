import type { Glimpse } from '../vision/evidence.ts'
import { alike, type Colours } from '../vision/tracking/look.ts'
import type { Rect } from '../world/mapping.ts'

/** One look at one object in one studied frame. */
export interface Moment extends Glimpse { colours: Colours; pace: number }

/** One object through a whole film, in the order of time. */
export interface Thread { id: number; label: string | null; moments: Moment[]; /** The numbers of the pieces it was put together from. */ parts: number[] }

/** Without a sight of it for this long it was gone. */
const BREAK = 1.6
/** Two pieces this far apart can still be one object that left and came back. */
const RETURN = 6
const SAME = 0.86
const FEWEST = 3

export const startOf = (t: Thread) => t.moments[0].seconds
export const endOf = (t: Thread) => t.moments[t.moments.length - 1].seconds
export const bestOf = (t: Thread) => t.moments.reduce((a, b) => (b.clarity > a.clarity ? b : a))

/** Where it is at a moment, between the two nearest looks at it. Null while it is out of view. */
export function boxAt({ moments }: Thread, seconds: number, gap = BREAK): Rect | null {
  const after = moments.findIndex((m) => m.seconds >= seconds)
  const [a, b] = [moments[after === -1 ? moments.length - 1 : after - 1], moments[after === -1 ? moments.length - 1 : after]]
  if (!a || !b) {
    const only = a ?? b
    return only && Math.abs(only.seconds - seconds) < 0.3 ? only.box : null
  }
  if (a === b) return Math.abs(a.seconds - seconds) < 0.3 ? a.box : null
  if (b.seconds - a.seconds > gap) return seconds - a.seconds < 0.3 ? a.box : b.seconds - seconds < 0.3 ? b.box : null
  const f = (seconds - a.seconds) / (b.seconds - a.seconds)
  const mix = (side: keyof Rect) => a.box[side] + (b.box[side] - a.box[side]) * f
  return { x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h') }
}

const colourOf = ({ moments }: Thread) => {
  const out = new Float32Array(64)
  for (const m of moments) for (let i = 0; i < 64; i++) out[i] += m.colours[i] / moments.length
  return out
}

/** Puts pieces together that are one object seen again. Keeps them apart when in doubt, because two mixed objects are worse than one in two pieces. */
export function joined(threads: Thread[]): Thread[] {
  const out: Thread[] = []
  for (const next of [...threads].sort((a, b) => startOf(a) - startOf(b))) {
    const colours = colourOf(next)
    const size = Math.sqrt(next.moments[0].box.w * next.moments[0].box.h)
    const fits = out.map((t) => {
      const last = t.moments[t.moments.length - 1]
      const pause = startOf(next) - last.seconds
      if (pause <= 0 || pause > RETURN || t.label !== next.label) return { t, score: 0 }
      const far = Math.hypot(last.box.x + last.box.w / 2 - next.moments[0].box.x - next.moments[0].box.w / 2, last.box.y + last.box.h / 2 - next.moments[0].box.y - next.moments[0].box.h / 2)
      // Shortly afterwards it cannot be on the other side of the picture.
      if (pause < 1.5 && far > 0.12 + pause * 0.4 + size) return { t, score: 0 }
      const likeness = alike(colourOf(t), colours)
      return { t, score: likeness > SAME ? likeness - pause * 0.01 : 0 }
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
    // Two candidates that look the same: nobody can say which one came back.
    if (fits.length && !(fits[1] && fits[0].score - fits[1].score < 0.04)) {
      const { t } = fits[0]
      out[out.indexOf(t)] = { ...t, moments: [...t.moments, ...next.moments], parts: [...t.parts, ...next.parts] }
    } else out.push(next)
  }
  return out
}

/** How much a thread is worth showing: long, clear and moving things first. */
export function worth(t: Thread) {
  const pace = t.moments.reduce((sum, m) => sum + Math.min(1, m.pace), 0) / t.moments.length
  return Math.min(1, t.moments.length / 20) * 0.5 + bestOf(t).clarity + pace * 0.4
}

export const worthy = (threads: Thread[], most: number) =>
  threads.filter((t) => t.moments.length >= FEWEST).sort((a, b) => worth(b) - worth(a)).slice(0, most).sort((a, b) => startOf(a) - startOf(b))

/**
 * How far to go to the next frame, in seconds. Things that move fast need frames close together, or they cannot be
 * told apart. When the film is long, what is left of the budget is spread over it instead.
 */
export function strideFor({ left, frames, pace }: { left: number; frames: number; pace: number }) {
  const affordable = left / Math.max(1, frames)
  const wanted = pace > 0.05 ? Math.min(0.5, Math.max(0.12, 0.3 / pace)) : 0.7
  return Math.max(affordable, wanted)
}

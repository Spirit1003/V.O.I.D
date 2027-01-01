import type { Point } from '../../world/mapping.ts'

/** Corners in every outline that is followed, so that one can turn into the next. */
const CORNERS = 96

/** The same number of points at equal distances around the outline. */
export function evenly(points: Point[], count = CORNERS): Point[] {
  const steps = points.map((p, i) => {
    const q = points[(i + 1) % points.length]
    return Math.hypot(q.x - p.x, q.y - p.y)
  })
  const round = steps.reduce((a, b) => a + b, 0)
  const out: Point[] = []
  let [i, passed] = [0, 0]
  for (let n = 0; n < count; n++) {
    const at = (n / count) * round
    while (i < points.length - 1 && passed + steps[i] < at) passed += steps[i++]
    const [p, q] = [points[i], points[(i + 1) % points.length]]
    const f = steps[i] ? Math.min(1, (at - passed) / steps[i]) : 0
    out.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f })
  }
  return out
}

/**
 * Moves an outline towards the newest one, so that it does not flicker between two tracings.
 * Both are in shares of their own box, so moving and growing are left out of it.
 */
export function steadied(before: Point[] | null, next: Point[]): Point[] {
  const fresh = evenly(next)
  if (!before) return fresh
  // Each tracing starts somewhere else, so the turn that fits best comes first.
  let best = Infinity
  let turn = 0
  for (let t = 0; t < CORNERS; t += 2) {
    let sum = 0
    for (let i = 0; i < CORNERS; i += 6) {
      const q = fresh[(i + t) % CORNERS]
      sum += (before[i].x - q.x) ** 2 + (before[i].y - q.y) ** 2
    }
    if (sum < best) [best, turn] = [sum, t]
  }
  // Trembling is evened out. A real change of shape is taken over, because the average of two poses is neither.
  const change = Math.sqrt(best / (CORNERS / 6))
  const share = Math.min(1, 0.45 + change * 9)
  return before.map((p, i) => {
    const q = fresh[(i + turn) % CORNERS]
    return { x: p.x + (q.x - p.x) * share, y: p.y + (q.y - p.y) * share }
  })
}

export interface Landmark { x: number; y: number; z: number }

export interface FaceReading {
  /** Numbers that change with where someone looks. Centred and scaled so that 1 is a large, ordinary change. */
  features: number[]
  /** 0 with the eyes open, 1 with them shut. Taken from the more open eye, so a wink is not a blink. */
  shut: number
}

/** Outer and inner corner, upper and lower lid, iris centre. Named by the side of the picture. */
const LEFT = { a: 33, b: 133, top: 159, bottom: 145, iris: 468 }
const RIGHT = { a: 362, b: 263, top: 386, bottom: 374, iris: 473 }

/** Reads one face. `matrix` is MediaPipe's 4 by 4 head pose, column by column. */
export function readFace(points: Landmark[], matrix: ArrayLike<number>, shapes: Record<string, number>, aspect: number): FaceReading | null {
  if (points.length < 478) return null
  const at = (i: number) => ({ x: points[i].x * aspect, y: points[i].y })
  const eye = ({ a, b, top, bottom, iris }: typeof LEFT) => {
    const [p, q, up, down, i] = [at(a), at(b), at(top), at(bottom), at(iris)]
    const [ux, uy] = [q.x - p.x, q.y - p.y]
    const width = Math.hypot(ux, uy) || 1e-6
    const [dx, dy] = [i.x - (p.x + q.x) / 2, i.y - (p.y + q.y) / 2]
    // Measured along and across the eye itself, so tilting the head changes little.
    return { h: (dx * ux + dy * uy) / width ** 2, v: (dy * ux - dx * uy) / width ** 2, lid: Math.hypot(up.x - down.x, up.y - down.y) / width, width, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
  }
  const [l, r] = [eye(LEFT), eye(RIGHT)]
  const s = (name: string) => shapes[name] ?? 0
  const h = (l.h + r.h) / 2 / 0.08
  const v = (l.v + r.v) / 2 / 0.04
  const across = (s('eyeLookOutLeft') + s('eyeLookInRight') - s('eyeLookInLeft') - s('eyeLookOutRight')) / 2 / 0.4
  const down = (s('eyeLookDownLeft') + s('eyeLookDownRight') - s('eyeLookUpLeft') - s('eyeLookUpRight')) / 2 / 0.4
  return {
    features: [
      h, v, across, down,
      ((l.lid + r.lid) / 2 - 0.3) / 0.1,
      Math.atan2(matrix[8] ?? 0, matrix[10] ?? 1) / 0.25,
      Math.asin(Math.max(-1, Math.min(1, -(matrix[9] ?? 0)))) / 0.25,
      ((l.x + r.x) / 2 / aspect - 0.5) / 0.15,
      ((l.y + r.y) / 2 - 0.45) / 0.15,
      (Math.hypot(r.x - l.x, r.y - l.y) - 0.2) / 0.08,
      h * h, v * v, h * v,
    ],
    shut: Math.min(s('eyeBlinkLeft'), s('eyeBlinkRight')),
  }
}

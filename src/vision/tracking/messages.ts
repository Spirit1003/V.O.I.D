import type { Point } from '../../world/mapping.ts'
import type { Seen, Wish } from './perception.ts'
import type { Budget } from './policy.ts'
import type { Tracked } from './tracker.ts'

/** What the page tells the worker. `run` numbers the sources, so that nothing from an old one is mistaken for the new one. */
export type Ask =
  | { t: 'start'; base: string }
  | { t: 'budget'; budget: Budget }
  | { t: 'frame'; run: number; at: number; image: ImageBitmap; gaze: Point | null; idle: boolean }
  | { t: 'wish'; run: number; number: number; wish: Wish }
  | { t: 'release' }
  | { t: 'reset' }
  /** One frame of an imported film. A new `job` starts from nothing. */
  | { t: 'sample'; job: number; seconds: number; image: ImageBitmap; seed?: Tracked['box'] }

export type Tell =
  | { t: 'ready'; detects: boolean; traces: boolean }
  /** `clarity`: how good a picture of what is followed this frame is. Null when it was not judged. */
  | ({ t: 'seen'; run: number; at: number; clarity: number | null } & Seen)
  | { t: 'sampled'; job: number; seconds: number; found: Sampled[]; seeded?: number | null; cut: boolean; /** Something moves that is not followed yet. */ stirs: boolean; spent: number }

/** One object in one frame of a film. */
export interface Sampled { id: number; box: Tracked['box']; label: string | null; /** How good a picture of it this is, 0 to 1. */ clarity: number; pace: number; colours: Float32Array }

/** How much of the computer following things may take. */
export type Effort = 'fast' | 'balanced' | 'high'

export interface Budget {
  /** Width of the picture sent to the worker. */
  width: number
  /** Milliseconds between two searches for objects while something is happening. */
  detectEvery: number
  /** Milliseconds between two tracings of the edge of what is followed. */
  traceEvery: number
  /** Milliseconds between two frames. */
  frameEvery: number
  /** The most frames of an imported film that are studied. */
  samples: number
}

export const BUDGETS: Record<Effort, Budget> = {
  fast: { width: 480, detectEvery: 650, traceEvery: 420, frameEvery: 60, samples: 120 },
  balanced: { width: 640, detectEvery: 320, traceEvery: 230, frameEvery: 30, samples: 260 },
  high: { width: 640, detectEvery: 170, traceEvery: 130, frameEvery: 15, samples: 480 },
}
const ORDER: Effort[] = ['fast', 'balanced', 'high']

/** Nothing moves and nobody is looking for anything, so a search now and then is enough. */
const QUIET = 4

/** When to search for objects next. Good tracks make it rare, trouble makes it immediate. */
export function detectAfter({ detectEvery }: Budget, { troubled, steady, quiet }: { troubled: boolean; steady: boolean; quiet: boolean }) {
  return troubled ? detectEvery * 0.4 : quiet ? detectEvery * QUIET : steady ? detectEvery * 1.8 : detectEvery
}

/** Busier than this, and the picture itself begins to stutter. */
const TOO_BUSY = 0.72
const RELAXED = 0.3

/**
 * Chooses the effort from how busy the worker really is. Goes down after 3 seconds of trouble and up only after
 * a long calm, and never up again to a step that failed, so that it does not swing back and forth.
 */
export class Governor {
  effort: Effort
  #ceiling = ORDER.length - 1
  #busySince = 0
  #calmSince = 0

  constructor(effort: Effort = 'balanced') { this.effort = effort }

  /** `load` is the share of the time spent working, 0 to 1. */
  update(load: number, now: number): Effort {
    const at = ORDER.indexOf(this.effort)
    this.#busySince = load > TOO_BUSY ? this.#busySince || now : 0
    this.#calmSince = load < RELAXED ? this.#calmSince || now : 0
    if (this.#busySince && now - this.#busySince > 3000 && at > 0) {
      this.#ceiling = at - 1
      this.effort = ORDER[at - 1]
      this.#busySince = 0
    } else if (this.#calmSince && now - this.#calmSince > 15_000 && at < this.#ceiling) {
      this.effort = ORDER[at + 1]
      this.#calmSince = 0
    }
    return this.effort
  }
}

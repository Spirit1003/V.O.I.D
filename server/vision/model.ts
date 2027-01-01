import type { ErrorCode, Spent } from '../../shared/types.ts'

export interface Picture {
  /** Base64, without a data: prefix. */
  data: string
  type: 'image/jpeg' | 'image/png' | 'image/webp'
}

export interface Question {
  pictures: Picture[]
  text: string
  /** Plain JSON Schema. Each adapter translates what its API needs. */
  schema: Record<string, unknown>
  /** Worth a stronger model and some thinking. Used for the second look, which nobody has to wait for. */
  careful?: boolean
  /** Added when a second model has to finish what the first one started. */
  again?: () => string
  /** Told what the answer cost, when the service says so. The last number counts. */
  spent?: (tokens: Spent) => void
}

/** One AI service. To add another: implement this, and list it in `index.ts`. */
export interface VisionService {
  id: string
  /** As shown to people, with the company, because it receives their pictures. */
  name: string
  hasKey: () => boolean
  /** Tried in order. The next one is used when a model is out of quota or unavailable. */
  models: (careful?: boolean) => string[]
  /** Streams the JSON answer as pieces of text. Throws a VisionError. */
  ask: (model: string, question: Question, signal: AbortSignal) => AsyncIterable<string>
}

export class VisionError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/** The answer stopped in the middle. What arrived is still good. */
export class CutShort extends VisionError {
  constructor(name: string) {
    super('upstream', `${name} stopped before its answer was finished.`)
  }
}

export const listFrom = (value: string | undefined, fallback: string) =>
  (value || fallback).split(',').map((m) => m.trim()).filter(Boolean)

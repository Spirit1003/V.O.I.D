import type { Api, VoiEvent } from '../shared/types.ts'
import { collectTrouble, HttpError, reasonFor } from './net.ts'

export type Emit = (event: VoiEvent) => void

/**
 * Runs one service's job and tells the viewer how it went. `run` says whether it found anything.
 * A failure never reaches the caller, and never stays hidden: requests that failed inside a job that carried on count too.
 */
export async function reported(api: Api, emit: Emit, since: number, run: () => Promise<boolean>) {
  const say = (state: 'working' | 'ok' | 'empty' | 'partial' | 'failed', detail?: string) =>
    emit({ t: 'source', ...api, state, detail, ms: Math.round(performance.now() - since) })
  say('working')
  let any = false
  const { trouble, done } = collectTrouble(async () => { any = await run() })
  try {
    await done
    if (trouble.length) say(any ? 'partial' : 'failed', trouble[0])
    else say(any ? 'ok' : 'empty')
  } catch (error) {
    // Some services say "nothing found" with a 404.
    if (error instanceof HttpError && error.status === 404) return say(any ? 'ok' : 'empty')
    console.warn(`[${api.id}] ${(error as Error).message}`)
    say('failed', trouble[0] ?? reasonFor(error))
  }
}

import type { ModeId } from '../../shared/modes.ts'
import type { Spent } from '../../shared/types.ts'
import { parsePartial } from '../partial-json.ts'
import { createReader, type Frames, type Handlers, prompt, promptForFrames, promptForName, SCHEMA, SCHEMA_FOR_FRAMES, type Told } from './answer.ts'
import { claude } from './claude.ts'
import { gemini } from './gemini.ts'
import { CutShort, type Question, VisionError, type VisionService } from './model.ts'

const SERVICES: VisionService[] = [gemini, claude]

/** VISION_PROVIDER decides. Without it, the first service with a key is used. */
export function service(): VisionService | null {
  const wanted = process.env.VISION_PROVIDER?.trim().toLowerCase()
  if (!wanted) return SERVICES.find((s) => s.hasKey()) ?? null
  const chosen = SERVICES.find((s) => s.id === wanted)
  if (!chosen) console.warn(`[vision] VISION_PROVIDER=${wanted} is unknown. Use one of: ${SERVICES.map((s) => s.id).join(', ')}.`)
  return chosen?.hasKey() ? chosen : null
}

type Read = (raw: any, complete: boolean) => boolean

/** Hears about every model that is tried, and why one was given up on. */
export type OnTry = (model: string, state: 'working' | 'ok' | 'partial' | 'failed', detail?: string, spent?: Spent) => void

/** "gemini-3.5-flash-lite" as people write it: "Gemini 3.5 Flash Lite". */
export const modelName = (id: string) =>
  id.replace(/(\d)-(\d{1,2})(?!\d)/g, '$1.$2').split('-').map((w) => w && w[0].toUpperCase() + w.slice(1)).join(' ')

/** Asks the chosen service, moving down its models until one has given a whole answer. */
export async function ask(question: Question, makeReader: () => Read, signal: AbortSignal, onTry: OnTry = () => {}) {
  const chosen = service()
  if (!chosen) throw new VisionError('no-key', 'Add a Gemini or Claude key to .env to have it recognised, or name it yourself.')
  let last: unknown = new VisionError('upstream', 'No vision model is available.')
  /** Whether anything readable arrived, from any of them. */
  let some = false
  for (const [i, model] of chosen.models(question.careful).entries()) {
    // A busy model is given up on in time for the next one to still be useful.
    const patience = AbortSignal.timeout(question.careful ? 10_000 : 30_000)
    const read = makeReader()
    let json = ''
    let cost: Spent | undefined
    const asked = { ...question, spent: (s: Spent) => { cost = s } }
    onTry(model, 'working')
    try {
      for await (const piece of chosen.ask(model, i ? { ...asked, text: question.text + (question.again?.() ?? '') } : asked, AbortSignal.any([signal, patience]))) {
        json += piece
        some = read(parsePartial(json), false) || some
      }
    } catch (caught) {
      const late = patience.aborted && !signal.aborted
      if (late) json = ''
      const error = late ? new VisionError('upstream', 'The vision model took too long.') : caught
      const cut = error instanceof CutShort
      if (!signal.aborted) onTry(model, cut && some ? 'partial' : 'failed', whyModel(error), cost)
      const next = error instanceof VisionError && (error.code === 'quota' || error.code === 'upstream') && (!json || cut)
      if (!next) throw error
      last = error
      continue
    }
    const understood = read(parsePartial(json), true)
    onTry(model, 'ok', undefined, cost)
    if (!understood) throw new VisionError('unrecognised', 'Nothing recognisable there.')
    return
  }
  // Half an answer is still worth showing. The list of services says that it was cut short.
  if (!some) throw last
}

const whyModel = (error: unknown) => {
  if (!(error instanceof VisionError)) return 'not reachable'
  if (error instanceof CutShort) return 'answer cut short'
  const status = /\((\d{3})\)/.exec(error.message)?.[1]
  return { quota: 'limit reached', 'bad-key': 'key not accepted' }[error.code as string] ?? (status ? `error ${status}` : /too long/.test(error.message) ? 'too slow' : 'no usable answer')
}

/** One description, which a second model can finish when the first one stops halfway. */
function tell(handlers: Handlers, frames?: Frames) {
  const told: Told = { topics: new Set() }
  return {
    reader: () => createReader(handlers, told, frames),
    again: () => (told.name ? `\nThis is: ${told.name}. Use exactly that name. Leave out these topics, they are done: ${[...told.topics].join(', ') || 'none'}.` : ''),
  }
}

const describeWith = (pictures: string[], text: string, handlers: Handlers, signal: AbortSignal, onTry?: OnTry, frames?: Frames) => {
  const { reader, again } = tell(handlers, frames)
  const several = !!frames?.more.length
  const all = several ? [...pictures, ...frames.more.map((f) => f.image)] : pictures
  return ask({
    pictures: all.map((data) => ({ data, type: 'image/jpeg' })), text: several ? `${text}\n${promptForFrames(frames)}` : text, schema: several ? SCHEMA_FOR_FRAMES : SCHEMA, again,
  }, reader, signal, onTry)
}

/** Everything about something already named, by a second look. */
export const describe = (image: string, name: string, mode: ModeId, handlers: Handlers, signal: AbortSignal, framed?: boolean, onTry?: OnTry, frames?: Frames) =>
  describeWith([image], `${prompt(mode, framed)}\nA careful check found that this is: ${name}. Use exactly that name, and describe that.`, handlers, signal, onTry, frames)

/** The first look. */
export const see = (image: string, mode: ModeId, handlers: Handlers, signal: AbortSignal, framed?: boolean, onTry?: OnTry, frames?: Frames) =>
  describeWith([image], prompt(mode, framed), handlers, signal, onTry, frames)

/** Fills every mode for something followed or typed. Never sees a picture. */
export const describeName = (name: string, kind: string, mode: ModeId, handlers: Handlers, signal: AbortSignal, onTry?: OnTry) =>
  describeWith([], promptForName(name, kind, mode), handlers, signal, onTry)

import { FIRST_MODE, isMode, type ModeId } from '../shared/modes.ts'
import { CATEGORIES } from '../shared/topics.ts'
import type { CategoryId, Fact, Health, Identity, VoiEvent } from '../shared/types.ts'
import { picturesFor } from './pictures.ts'
import { type Emit, identifyByName, retrieve } from './retrieve.ts'
import { check, isDoubtful, isGuess, mustWait, survives } from './vision/check.ts'
import { describe, describeName, modelName, type OnTry, see, service } from './vision/index.ts'
import type { Frame, Frames } from './vision/answer.ts'
import { VisionError } from './vision/model.ts'

const MAX_IMAGE = 2_000_000
/** Further frames are small, and more than this many cost more than they tell. */
const MAX_FRAME = 500_000
const MAX_FRAMES = 3
const isJpeg = (x: unknown, most: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= most && /^[A-Za-z0-9+/=]+$/.test(x)
const seconds = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null)

function framesFrom(body: any): Frames {
  const more = (Array.isArray(body.more) ? body.more : []).slice(0, MAX_FRAMES)
    .flatMap((f: any): Frame[] => (isJpeg(f?.image, MAX_FRAME) ? [{ image: f.image, seconds: seconds(f.seconds) }] : []))
  return { seconds: seconds(body.seconds), more }
}

/** The whole API, as one standard fetch handler shared by dev and production. */
export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url)
  if (url.pathname === '/api/health') {
    const vision = service()
    return Response.json({ vision: !!vision, model: vision?.models()[0] ?? null, sentTo: vision?.name ?? null } satisfies Health)
  }
  if (url.pathname === '/api/identify' && req.method === 'POST') {
    // JSON only: a page on another site cannot send this without a preflight, so it cannot spend the key.
    if (!req.headers.get('content-type')?.startsWith('application/json')) return Response.json({ message: 'Send JSON.' }, { status: 415 })
    const body = await req.json().catch(() => null)
    const image = body?.image
    if (!isJpeg(image, MAX_IMAGE)) {
      return Response.json({ message: 'Expected a base64 JPEG under 1.5 MB.' }, { status: 400 })
    }
    return stream(req.signal, (emit, signal, since) => identifyImage(image, { poor: body.poor === true, framed: body.framed === true, cropped: body.cropped === true, frames: framesFrom(body) }, modeFrom(body.mode), emit, signal, since))
  }
  if (url.pathname === '/api/explore') {
    const name = url.searchParams.get('name')?.trim().slice(0, 120)
    const hint = url.searchParams.get('category')
    const code = url.searchParams.get('code') ?? undefined
    if (code && !/^\d{6,14}$/.test(code)) return Response.json({ message: 'Expected a barcode of 6 to 14 digits.' }, { status: 400 })
    if (!name) return Response.json({ message: 'Expected a name.' }, { status: 400 })
    const category = hint && hint in CATEGORIES ? (hint as CategoryId) : undefined
    return stream(req.signal, (emit, signal, since) =>
      exploreName(name, category, code, modeFrom(url.searchParams.get('mode')), url.searchParams.has('row'), emit, signal, since))
  }
  return Response.json({ message: 'Not found.' }, { status: 404 })
}

/** Shows each AI model that is tried beside the other services. */
const modelReport = (id: string, gives: string, emit: Emit, ms: () => number): OnTry => (model, state, detail, spent) =>
  emit({ t: 'source', id: `ai-${id}-${model}`, name: modelName(model), gives, state, detail, spent, ms: ms() })

/**
 * Lookups start as soon as the name is readable, while the model is still writing.
 * A doubtful name is challenged at the same moment, so the second look costs little waiting.
 */
async function identifyImage(image: string, { poor, framed, cropped, frames }: { poor: boolean; framed: boolean; cropped: boolean; frames: Frames }, mode: ModeId, emit: Emit, signal: AbortSignal, since: number) {
  const ms = () => Math.round(performance.now() - since)
  const jobs: Promise<unknown>[] = []
  const looking = modelReport('see', 'Recognition, estimates', emit, ms)
  /** Whichever answer currently stands. Anything still arriving about a replaced one is dropped. */
  let standing = 0
  /** What is said about a name that may not hold. Nobody sees it until the second look agrees. */
  let waiting: VoiEvent[] | null = null
  const about = (mine: number): Emit => (event) => {
    if (mine !== standing) return
    if (waiting && event.t !== 'source') waiting.push(event)
    else emit(event)
  }
  const goOn = () => {
    const held = waiting ?? []
    waiting = null
    held.forEach(emit)
  }
  /** Saying so is better than a page of facts about a guess. */
  const giveUp = ({ visible }: Identity) => {
    standing = Infinity
    waiting = null
    const seen = visible ? `I can make out ${visible[0].toLowerCase()}${visible.slice(1).replace(/\.$/, '')}, but not what it is.` : 'There is not enough to see here.'
    emit({ t: 'error', code: 'unclear', message: `${seen} Go closer, hold still, or put a frame around it.` })
  }
  const facts = (mine: number) => (list: Fact[]) => {
    const say = about(mine)
    // A warning does not wait for the right name.
    const urgent = list.filter(({ topic, value }) => topic === 'mood' && value.shape === 'level' && value.at >= 3)
    if (urgent.length && mine === standing) emit({ t: 'facts', facts: urgent, ms: ms() })
    say({ t: 'facts', facts: list, ms: ms() })
    for (const { value } of list) {
      if (value.shape === 'peers' && mine === standing) jobs.push(picturesFor(value.peers, (pictures) => say({ t: 'pictures', pictures, ms: ms() }), say, since))
    }
  }

  const challenge = async (first: Identity) => {
    // Never surer than "probably" when nothing could confirm it.
    const doubted: Identity = { ...first, confidence: Math.min(first.confidence, 0.55), check: undefined }
    try {
      const verdict = await check(image, first, poor, signal, framed, modelReport('check', 'Second look', emit, ms), frames)
      if (standing === Infinity) return
      if (verdict.kind === 'same') {
        goOn()
        emit({ t: 'identity', identity: { ...first, confidence: Math.max(first.confidence, verdict.confidence), check: 'held' }, ms: ms() })
      } else if (verdict.kind === 'unsure') {
        if (!survives(first, poor, verdict.won)) return giveUp(first)
        goOn()
        emit({ t: 'identity', identity: { ...doubted, couldAlsoBe: verdict.couldAlsoBe }, ms: ms() })
      } else {
        standing++
        waiting = null
        const { name, confidence, couldAlsoBe } = verdict
        const replace = (about: Identity) => {
          const identity: Identity = { ...about, name, confidence, couldAlsoBe, corrected: first.name, check: 'held' }
          emit({ t: 'identity', identity, replaces: true, ms: ms() })
          jobs.push(retrieve(identity, tell, since, cropped))
        }
        const tell = about(standing)
        let named = false
        await describe(image, name, mode, { identity: (i) => { named = true; replace(i) }, facts: facts(standing) }, signal, framed, looking, frames).catch((error) => {
          if (signal.aborted) throw error
          console.warn(`[describe] ${(error as Error).message}`)
        })
        if (!named) replace((await identifyByName(name, first.category)) ?? { ...first, scientificName: undefined, wikipediaTitle: name, searchQuery: name })
      }
    } catch (error) {
      if (signal.aborted) return
      console.warn(`[check] ${(error as Error).message}`)
      // Nobody could confirm it, so only a fairly good first look is kept.
      if (standing !== 0) return
      if (waiting && first.confidence < 0.7) return giveUp(first)
      goOn()
      emit({ t: 'identity', identity: doubted, ms: ms() })
    }
  }

  try {
    await see(image, mode, {
      identity(first) {
        if (isGuess(first)) return giveUp(first)
        const doubtful = isDoubtful(first, poor)
        if (mustWait(first, poor)) waiting = []
        about(0)({ t: 'identity', identity: doubtful ? { ...first, check: 'checking' } : first, ms: ms() })
        jobs.push(retrieve(first, about(0), since, cropped))
        if (doubtful) jobs.push(challenge(first))
      },
      facts: facts(0),
    }, signal, framed, looking, frames)
  } finally {
    // Jobs can add jobs, so keep going until none are left.
    for (let i = 0; i < jobs.length; i++) await jobs[i]
  }
}

/**
 * Something known by name. The databases answer first, and the model adds what they lack,
 * so every mode has something to show. Without a key, the databases answer alone.
 */
async function exploreName(name: string, category: CategoryId | undefined, code: string | undefined, mode: ModeId, hasRow: boolean, emit: Emit, signal: AbortSignal, since: number) {
  const ms = () => Math.round(performance.now() - since)
  const jobs: Promise<unknown>[] = []
  const known = await identifyByName(name, category, code)
  const start = (identity: Identity) => {
    emit({ t: 'identity', identity, ms: ms() })
    jobs.push(retrieve(identity, emit, since, true))
  }
  if (known) start(known)
  let trusted = !!known
  if (!service()) emit({ t: 'source', id: 'ai', name: 'AI model', gives: 'Estimates', state: 'empty', detail: 'no key set', ms: ms() })
  else {
    await describeName(known?.name ?? name, known?.kind ?? '', mode, {
      identity(guess) {
        if (known || guess.confidence < 0.4) return
        trusted = true
        start({ ...guess, name })
      },
      facts(list) {
        // The client may already have a row of neighbours, and parts cannot be placed without a picture.
        const facts = list.filter(({ value }) => trusted && value.shape !== 'parts' && !(hasRow && value.shape === 'peers'))
        if (!facts.length) return
        emit({ t: 'facts', facts, ms: ms() })
        for (const { value } of facts) if (value.shape === 'peers') jobs.push(picturesFor(value.peers, (pictures) => emit({ t: 'pictures', pictures, ms: ms() }), emit, since))
      },
    }, signal, modelReport('name', 'Estimates', emit, ms)).catch((error) => {
      if (!signal.aborted) console.warn(`[describe] ${(error as Error).message}`)
    })
  }
  for (let i = 0; i < jobs.length; i++) await jobs[i]
  if (!trusted) throw new VisionError('unrecognised', `Nothing found for "${name}".`)
}

const modeFrom = (x: unknown): ModeId => (isMode(x) ? x : FIRST_MODE)

/** Newline-delimited JSON: simple to produce, simple to read, and it streams. */
function stream(signal: AbortSignal, run: (emit: Emit, signal: AbortSignal, since: number) => Promise<void>) {
  const encoder = new TextEncoder()
  const since = performance.now()
  const gone = new AbortController()
  signal.addEventListener('abort', () => gone.abort(), { once: true })
  const body = new ReadableStream({
    async start(controller) {
      const emit = (event: VoiEvent) => {
        if (!gone.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      try {
        await run(emit, gone.signal, since)
      } catch (error) {
        if (gone.signal.aborted) return
        const known = error instanceof VisionError
        if (!known) console.error(error)
        emit({ t: 'error', code: known ? error.code : 'upstream', message: known ? error.message : 'The lookup failed. Check your connection.' })
      }
      emit({ t: 'done', ms: Math.round(performance.now() - since) })
      if (!gone.signal.aborted) controller.close()
    },
    cancel: () => gone.abort(),
  })
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } })
}

import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** Identifies the client to public APIs without naming a person. */
const USER_AGENT = 'VOID/0.1 (experimental object lookup; local use)'
const CACHE_DIR = path.resolve('.cache')
const DAY = 86_400_000

const memory = new Map<string, { until: number; at: number; body: unknown }>()
const inFlight = new Map<string, Promise<Answer>>()

interface Answer { body: unknown; /** When the source itself was asked, which can be days ago. */ at: number }

export class HttpError extends Error {
  status: number
  constructor(status: number, url: string) {
    super(`${status} from ${new URL(url).host}`)
    this.status = status
  }
}

interface Options {
  timeout?: number
  ttl?: number
  /** Least time between two requests to this host, for services that ask for it. */
  gap?: number
}

/** What went wrong, in words short enough to stand beside a service's name. */
export function reasonFor(error: unknown): string {
  if (error instanceof HttpError) {
    return error.status === 429 ? 'limit reached' : error.status === 503 ? 'too busy' : error.status === 401 || error.status === 403 ? `refused (${error.status})` : `error ${error.status}`
  }
  const { name } = error as Error
  if (name === 'TimeoutError' || name === 'AbortError') return 'too slow'
  if (name === 'SyntaxError') return 'unreadable answer'
  return name === 'TypeError' ? 'not reachable' : 'unexpected error'
}

interface Notes { trouble: string[]; oldest?: number }
const listening = new AsyncLocalStorage<Notes>()
/** Runs a job and collects every failed request inside it, including the ones the job shrugs off. */
export function collectTrouble<T>(run: () => Promise<T>) {
  const notes: Notes = { trouble: [] }
  return { trouble: notes.trouble, done: listening.run(notes, run) }
}

/** The day the answers used in this job so far were fetched, as YYYY-MM-DD. The oldest one counts. */
export const retrievedOn = () => new Date(listening.getStore()?.oldest ?? Date.now()).toISOString().slice(0, 10)

/** For a job that borrows another service's answer: that service reports its own trouble. */
export const borrowed = <T>(run: () => Promise<T>) => listening.run({ trouble: [] }, run).catch(() => null)

const nextTurn = new Map<string, number>()
async function waitTurn(url: string, gap: number) {
  const { host } = new URL(url)
  const at = Math.max(Date.now(), nextTurn.get(host) ?? 0)
  nextTurn.set(host, at + gap)
  if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()))
}

/**
 * GET JSON with a timeout, one shared request per URL, and a disk cache.
 * The cache matters: one price source allows only 100 lookups a day.
 */
export async function getJson<T>(url: string, options: Options = {}): Promise<T> {
  try {
    const { body, at } = await request(url, options)
    const notes = listening.getStore()
    if (notes) notes.oldest = Math.min(notes.oldest ?? at, at)
    return body as T
  } catch (error) {
    // A missing record is an answer. Everything else is trouble the viewer should hear about.
    if (!(error instanceof HttpError && error.status === 404)) listening.getStore()?.trouble.push(reasonFor(error))
    throw error
  }
}

async function request(url: string, { timeout = 7000, ttl = 7 * DAY, gap = 0 }: Options): Promise<Answer> {
  const held = memory.get(url)
  if (held && held.until > Date.now()) return held
  const pending = inFlight.get(url)
  if (pending) return pending

  const job = (async (): Promise<Answer> => {
    const file = path.join(CACHE_DIR, createHash('sha1').update(url).digest('hex') + '.json')
    const saved = await readFile(file, 'utf8').then(JSON.parse, () => null)
    if (saved && Date.now() - saved.at < ttl) {
      return remember(url, saved.body, saved.at, ttl)
    }
    const ask = () => fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(timeout),
    })
    if (gap) await waitTurn(url, gap)
    let res = await ask()
    // Wikipedia asks fast callers to wait a few seconds. A source that names hours is out for today.
    const wait = Number(res.headers.get('retry-after'))
    if (res.status === 429 && wait > 0 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000 + Math.random() * 500))
      res = await ask()
    } else if (res.status === 503) {
      // Usually a busy moment. MusicBrainz also says this when asked twice within a second.
      await new Promise((r) => setTimeout(r, 1100))
      res = await ask()
    }
    if (!res.ok) throw new HttpError(res.status, url)
    const body = await res.json()
    // Some of these APIs report failure inside a 200. That must not be cached or read as "no results".
    if (body?.error || body?.errors?.length) {
      const said = JSON.stringify(body.error ?? body.errors)
      throw new HttpError(/busy|maxlag/i.test(said) ? 503 : /limit|quota/i.test(said) ? 429 : 502, url)
    }
    mkdir(CACHE_DIR, { recursive: true })
      .then(() => writeFile(file, JSON.stringify({ at: Date.now(), body })))
      .catch(() => {})
    return remember(url, body, Date.now(), ttl)
  })()

  inFlight.set(url, job)
  try {
    return await job
  } finally {
    inFlight.delete(url)
  }
}

function remember(url: string, body: unknown, at: number, ttl: number): Answer {
  if (memory.size > 400) memory.delete(memory.keys().next().value!)
  const answer = { until: at + ttl, at, body }
  memory.set(url, answer)
  return answer
}

export function withParams(base: string, params: Record<string, string | number>) {
  const url = new URL(base)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value))
  return url.toString()
}

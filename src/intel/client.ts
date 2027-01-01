import type { ModeId } from '../../shared/modes.ts'
import type { ErrorCode, Fact, Health, VoiEvent } from '../../shared/types.ts'
import type { Evidence } from '../vision/evidence.ts'
import { cropForVision, type Subject } from '../vision/subject.ts'
import type { Feed } from '../world/feed.ts'
import type { Rect } from '../world/mapping.ts'
import { ONLINE } from '../place.ts'

type OnEvent = (event: VoiEvent) => void

const NO_SERVER: Health = { vision: false, model: null, sentTo: null }
const onlyInFull = (on: OnEvent) => fail(on, 'online', 'This online demo replays recordings. To look up anything else, run V.O.I.D on your own computer.')

export const getHealth = (): Promise<Health> =>
  ONLINE ? Promise.resolve(NO_SERVER) : fetch('/api/health').then((r) => r.json()).catch(() => NO_SERVER)

/** Asks what this is. The demo replays a recording and never touches the network. */
export async function identify(subject: Subject, feed: Feed, mode: ModeId, on: OnEvent, signal: AbortSignal, more: Promise<Evidence[]> | null = null, seconds: number | null = null) {
  if (feed.kind === 'demo') return replay(subject, feed, on, signal)
  if (ONLINE) return onlyInFull(on)
  const { image, area } = cropForVision(subject)
  // Other frames help, but nobody waits long for them.
  const others = more ? await Promise.race([more.catch(() => []), wait(MOST_WAIT, signal).then(() => [])]) : []
  signal.throwIfAborted()
  const res = await fetch('/api/identify', {
    method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image, mode, poor: subject.poor, framed: !!subject.framed, cropped: !subject.complete,
      ...(others.length && { seconds, more: others.map((o) => ({ image: o.image.split(',')[1], seconds: o.seconds })) }) }),
  })
  await read(res, (event) => on(event.t === 'facts' ? { ...event, facts: event.facts.map((f) => toFrameSpace(f, area)) } : event))
}

/** Looks something up by name. No image is sent. */
export async function explore(what: { name: string; category?: string; code?: string; mode?: ModeId; row?: string }, on: OnEvent, signal: AbortSignal) {
  if (ONLINE) return onlyInFull(on)
  const query = new URLSearchParams(Object.entries(what).filter((e): e is [string, string] => !!e[1]))
  await read(await fetch(`/api/explore?${query}`, { signal }), on)
}

const MOST_WAIT = 700

async function read(res: Response, on: OnEvent) {
  if (!res.ok || !res.body) return fail(on, 'upstream', 'The V.O.I.D server did not answer. Is it still running?')
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const lines = (rest + value).split('\n')
    rest = lines.pop()!
    for (const line of lines) if (line) on(JSON.parse(line))
  }
}

export const fail = (on: OnEvent, code: ErrorCode, message: string) => {
  on({ t: 'error', code, message })
  on({ t: 'done', ms: 0 })
}

/** The model places parts within its crop. Everything else in the client uses the whole frame. */
export function toFrameSpace(fact: Fact, area: Rect): Fact {
  if (fact.value.shape !== 'parts') return fact
  const parts = fact.value.parts.map((p) => ({ ...p, x: area.x + p.x * area.w, y: area.y + p.y * area.h }))
  return { ...fact, value: { shape: 'parts', parts } }
}

async function replay(subject: Subject, feed: Extract<Feed, { kind: 'demo' }>, on: OnEvent, signal: AbortSignal) {
  if (overlap(subject.outline.box, feed.scene.target) < (subject.framed ? 0.3 : 0.45)) {
    await wait(500, signal)
    return fail(on, 'unrecognised', subject.framed
      ? `The demo only knows the whole ${feed.scene.label.toLowerCase()}. Frame all of it, or use your camera to explore parts.`
      : `The demo only has answers for the ${feed.scene.label.toLowerCase()} in this picture.`)
  }
  const start = performance.now()
  for (const event of feed.scene.events) {
    if ('ms' in event) await wait(event.ms - (performance.now() - start), signal)
    signal.throwIfAborted()
    on(event)
  }
}

/** Shared area over combined area. */
export function overlap(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (a.w * a.h + b.w * b.h - w * h)
}

const wait = (ms: number, signal: AbortSignal) =>
  ms <= 0 ? Promise.resolve() : new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  })

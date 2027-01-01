import { afterEach, describe, expect, it, vi } from 'vitest'
import { borrowed, getJson, HttpError, reasonFor } from '../server/net.ts'
import { reported } from '../server/report.ts'
import { modelName } from '../server/vision/index.ts'
import type { VoiEvent } from '../shared/types.ts'
import { type Job, servicesOf, trackJob } from '../src/intel/apis.ts'

const api = { id: 'x', name: 'X', gives: 'Things' }
async function outcome(run: () => Promise<boolean>) {
  const events: VoiEvent[] = []
  await reported(api, (e) => events.push(e), performance.now(), run)
  return events.map((e) => (e.t === 'source' ? [e.state, e.detail] : e.t))
}

describe('reporting a service', () => {
  let n = 0
  const answer = (status: number, body: unknown = {}) => vi.stubGlobal('fetch', async () => Response.json(body, { status }))
  /** Never seen before, so neither cache can answer. */
  const ask = () => getJson(`https://example.org/${Date.now()}-${n++}`, { ttl: 0 })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('says what was found, or that nothing was', async () => {
    expect(await outcome(async () => true)).toEqual([['working', undefined], ['ok', undefined]])
    expect((await outcome(async () => false))[1][0]).toBe('empty')
  })
  it('says why it failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    answer(429)
    expect((await outcome(async () => { await ask(); return true }))[1]).toEqual(['failed', 'limit reached'])
  })
  it('does not hide a failure that the job itself shrugged off', async () => {
    answer(500)
    expect((await outcome(async () => { await ask().catch(() => null); return true }))[1]).toEqual(['partial', 'error 500'])
    expect((await outcome(async () => { await ask().catch(() => null); return false }))[1]).toEqual(['failed', 'error 500'])
  })
  it('treats a missing record as an answer', async () => {
    answer(404)
    expect((await outcome(async () => { await ask().catch(() => null); return false }))[1][0]).toBe('empty')
    expect((await outcome(async () => { await ask(); return false }))[1][0]).toBe('empty')
  })
  it('does not blame a service for another one it borrowed from', async () => {
    answer(500)
    expect((await outcome(async () => { await borrowed(ask); return false }))[1][0]).toBe('empty')
  })
  it('names the reasons in plain words', () => {
    expect(reasonFor(new HttpError(403, 'https://a.b'))).toBe('refused (403)')
    expect(reasonFor(new DOMException('', 'TimeoutError'))).toBe('too slow')
    expect(reasonFor(new TypeError('fetch failed'))).toBe('not reachable')
  })
  it('writes model names the way people do', () => {
    expect(modelName('gemini-3.5-flash-lite')).toBe('Gemini 3.5 Flash Lite')
    expect(modelName('claude-opus-5-6')).toBe('Claude Opus 5.6')
  })
})

describe('the list of services', () => {
  const run = (...events: [string, string, Job['state'], number, string?][]) =>
    servicesOf(events.reduce<Job[]>((jobs, [id, name, state, ms, detail]) => trackJob(jobs, { id, name, state, ms, detail, gives: id }), []))

  it('puts trouble first and keeps the reason', () => {
    const list = run(['a', 'A', 'working', 0], ['b', 'B', 'working', 0], ['a', 'A', 'ok', 300], ['b', 'B', 'failed', 900, 'too slow'])
    expect(list.map((s) => [s.name, s.state, s.detail, s.took])).toEqual([['B', 'failed', 'too slow', 900], ['A', 'ok', undefined, 300]])
  })
  it('shows one line for a service with two jobs, and never lets one hide the failure of the other', () => {
    const [only, ...none] = run(['a1', 'A', 'ok', 100], ['a2', 'A', 'failed', 200, 'error 503'])
    expect(none).toEqual([])
    expect(only).toMatchObject({ name: 'A', state: 'partial', detail: 'error 503', gives: ['a1', 'a2'] })
  })
  it('measures each job from its own start', () => {
    expect(run(['a', 'A', 'working', 1000], ['a', 'A', 'ok', 1400])[0].took).toBe(400)
  })
})

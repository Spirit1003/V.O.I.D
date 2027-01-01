import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handle } from '../server/handler.ts'
import { CONTEXT, prompt } from '../server/vision/answer.ts'
import type { VoiEvent } from '../shared/types.ts'

let n = 0
/** A name no cache has seen, so nothing but the stub can answer. */
const unknown = (name: string) => `${name} ${Date.now()}${n++}`
const first = (more: object) => ({
  visible: 'A pale, soft shape with two dark spots', clear: true, name: 'Ghost', kind: 'phantom', category: 'object', aisle: 'other', confidence: 0.7, couldAlsoBe: ['Paper'],
  searchQuery: 'ghost', sizeAxis: 'height', parts: [], peers: [], facts: [{ topic: 'history', form: 'text', text: 'Old.', confidence: 0.9 }], ...more,
})
const contest = (scores: Record<string, number>, group = '') => ({ features: ['pale'], candidates: Object.entries(scores).map(([name, score]) => ({ name, against: '', score })), group })

describe('when the picture does not say what it is', () => {
  const env = { ...process.env }
  beforeEach(() => {
    Object.assign(process.env, { GEMINI_API_KEY: 'k', GEMINI_MODELS: 'usual', GEMINI_CHECK_MODELS: 'careful', VISION_PROVIDER: 'gemini' })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); vi.restoreAllMocks() })

  async function look(poor: boolean, answer: object, check?: object) {
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.includes('generativelanguage')) return Response.json({}, { status: 404 })
      const reply = url.includes('/careful:') ? check : answer
      if (!reply) return Response.json({}, { status: 429 })
      return new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }] })}\n\n`)
    })
    const res = await handle(new Request('http://x/api/identify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: 'AAAA', poor, mode: 'explorer' }) }))
    const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as VoiEvent)
    return {
      names: events.flatMap((e) => (e.t === 'identity' ? [e.identity.name] : [])),
      topics: events.flatMap((e) => (e.t === 'facts' ? e.facts.map((f) => f.topic) : [])),
      error: events.find((e) => e.t === 'error'),
    }
  }

  it('says so, and says what it does see, instead of naming a ghost', async () => {
    const { names, topics, error } = await look(true, first({ name: unknown('Ghost') }), contest({ Paper: 0.5, Cloth: 0.45 }))
    expect([names, topics]).toEqual([[], []])
    expect(error).toMatchObject({ code: 'unclear', message: expect.stringMatching(/^I can make out a pale, soft shape with two dark spots, but not what it is\./) })
  })
  it('believes a model that admits it cannot tell, also without a name', async () => {
    for (const answer of [first({ clear: false }), first({ clear: false, name: '', facts: [] }), first({ confidence: 0.3 })]) {
      const { names, error } = await look(false, answer)
      expect(names).toEqual([])
      expect(error).toMatchObject({ code: 'unclear' })
    }
  })
  it('still says "probably" when a poor picture holds up', async () => {
    const name = unknown('Teapot')
    const { names, topics, error } = await look(true, first({ name }), contest({ [name]: 0.95, Kettle: 0.3 }))
    expect(new Set(names)).toEqual(new Set([name]))
    expect(topics).toContain('history')
    expect(error).toBeUndefined()
  })
  it('does not trust a middling name on a poor picture when nobody can check it', async () => {
    expect((await look(true, first({ name: unknown('Ghost'), confidence: 0.6 }))).error).toMatchObject({ code: 'unclear' })
  })
  it('warns of an angry person at once, whatever happens to the name', async () => {
    const mood = { level: 3, signs: 'raised fist', advice: 'step back' }
    expect((await look(true, first({ name: unknown('Hoodie'), mood }), contest({ Coat: 0.5 }))).topics).toEqual(['mood'])
  })
})

describe('what the AI is told', () => {
  it('knows it is an AR tool, looks at what a screen shows, and names nobody by their face', () => {
    const all = prompt('explorer')
    expect(all.startsWith(CONTEXT)).toBe(true)
    expect(all).toMatch(/augmented reality/)
    expect(all).toMatch(/screen, photo, poster.*what it shows is the subject/)
    expect(all).toMatch(/Never say or guess who a person is/)
  })
})

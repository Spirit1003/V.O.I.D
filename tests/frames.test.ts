import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promptForFrames } from '../server/vision/answer.ts'
import { handle } from '../server/handler.ts'
import type { Fact, VoiEvent } from '../shared/types.ts'

const seen = { what: 'It folds its wings before it dives', pictures: [1, 3], concluded: true }
const reply = (more: object = {}) => ({ visible: 'a grey bird', clear: true, name: 'Moka pot', kind: 'pot', category: 'object', aisle: 'other', confidence: 0.95, couldAlsoBe: [], searchQuery: 'x', sizeAxis: 'height', parts: [], peers: [], facts: [], ...more })

describe('several frames of one object', () => {
  const env = { ...process.env }
  let asked: any[] = []
  let answer: object = reply({ seen })
  beforeEach(() => {
    asked = []
    Object.assign(process.env, { GEMINI_API_KEY: 'k', GEMINI_MODELS: 'one', VISION_PROVIDER: 'gemini' })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!String(url).includes('generativelanguage')) return new Response('{}', { status: 404 })
      asked.push(JSON.parse(String(init!.body)))
      return new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] }, finishReason: 'STOP' }] })}\r\n\r\n`)
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); vi.restoreAllMocks() })

  async function identify(body: object) {
    const res = await handle(new Request('http://x/api/identify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: 'AAAA', mode: 'explorer', ...body }) }))
    const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as VoiEvent)
    return events.flatMap((e): Fact[] => (e.t === 'facts' ? e.facts : [])).filter((f) => f.topic === 'seen')
  }
  const three = { seconds: 4, more: [{ image: 'BBBB', seconds: 6.2 }, { image: 'CCCC', seconds: 65 }] }

  it('go to the model in one call, with their times and a warning not to mix objects', async () => {
    await identify(three)
    expect(asked).toHaveLength(1)
    const parts = asked[0].contents[0].parts
    expect(parts.filter((p: any) => p.inlineData).map((p: any) => p.inlineData.data)).toEqual(['AAAA', 'BBBB', 'CCCC'])
    expect(parts.at(-1).text).toMatch(/0:04 \(picture 1\), 0:06 \(picture 2\), 1:05 \(picture 3\)/)
    expect(parts.at(-1).text).toMatch(/never mix two objects/)
  })
  it('give a conclusion that says it is one, and from which moments', async () => {
    const [fact] = await identify(three)
    expect(fact).toMatchObject({ label: 'Concluded from 0:04 and 1:05', seen: { at: [4, 65], concluded: true } })
    expect(fact.source).toBeUndefined()
  })
  it('keep apart what is plainly visible', async () => {
    answer = reply({ seen: { ...seen, pictures: [2], concluded: false } })
    expect((await identify(three))[0]).toMatchObject({ label: 'Seen at 0:06', seen: { concluded: false } })
    expect((await identify({ more: [{ image: 'BBBB', seconds: null }] }))[0].label).toBe('Seen while it moved')
  })
  it('never support a claim about a picture that was not sent', async () => {
    answer = reply({ seen: { ...seen, pictures: [9] } })
    expect(await identify(three)).toEqual([])
  })
  it('change nothing for a single picture', async () => {
    answer = reply({ seen })
    expect(await identify({})).toEqual([])
    expect(JSON.stringify(asked[0].generationConfig)).not.toContain('"seen"')
    expect(promptForFrames({ seconds: null, more: [] })).toBe('')
  })
  it('are limited in number and checked one by one', async () => {
    await identify({ more: [{ image: '<script>' }, null, ...Array.from({ length: 6 }, () => ({ image: 'DDDD', seconds: 'soon' }))] })
    expect(asked[0].contents[0].parts.length).toBeLessThanOrEqual(5)
    expect(JSON.stringify(asked[0])).not.toContain('<script>')
  })
})

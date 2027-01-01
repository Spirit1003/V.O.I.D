import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { see } from '../server/vision/index.ts'

const base = { kind: 'coffee maker', category: 'object', aisle: 'other', confidence: 0.9, couldAlsoBe: [], searchQuery: 'x', sizeAxis: 'height', parts: [], peers: [] }
const say = (topic: string) => ({ topic, form: 'text', text: `About ${topic}.`, confidence: 0.9 })
const whole = (name: string, ...topics: string[]) => JSON.stringify({ name, ...base, facts: topics.map(say) })

/** Speaks as the real service does. Without a reason to stop, the answer was cut off. */
const answer = (text: string, finishReason?: string) => {
  const chunk = (part: object) => `data: ${JSON.stringify({ candidates: [part] })}\r\n\r\n`
  return new Response(chunk({ content: { parts: [{ text }] } }) + chunk({ content: { parts: [] }, finishReason }))
}

describe('an answer that stops halfway', () => {
  const env = { ...process.env }
  beforeEach(() => { Object.assign(process.env, { GEMINI_API_KEY: 'k', GEMINI_MODELS: 'first,second', VISION_PROVIDER: 'gemini' }) })
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals() })

  async function run(...answers: Response[]) {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      asked.push(JSON.parse(String(init.body)).contents[0].parts.at(-1).text)
      return answers.shift()
    })
    const [names, topics, tries] = [[] as string[], [] as string[], [] as string[]]
    await see('AAAA', 'explorer', { identity: (i) => names.push(i.name), facts: (f) => topics.push(...f.map((x) => x.topic)) }, new AbortController().signal, false,
      (model, state, detail) => { if (state !== 'working') tries.push([model, state, detail].filter(Boolean).join(' ')) })
    return { asked, names, topics, tries }
  }
  const half = whole('Moka pot', 'hazard', 'history', 'surprise', 'culture').split('"surprise"')[0]

  it('is finished by the next model, without repeating or renaming anything', async () => {
    const { asked, names, topics, tries } = await run(answer(half), answer(whole('Percolator', 'history', 'surprise', 'culture'), 'STOP'))
    expect(names).toEqual(['Moka pot'])
    expect(topics).toEqual(['hazard', 'history', 'surprise', 'culture'])
    expect(asked[1]).toMatch(/This is: Moka pot\. Use exactly that name\. Leave out these topics, they are done: (mood, )?hazard, history/)
    expect(tries).toEqual(['first partial answer cut short', 'second ok'])
  })
  it('keeps what arrived when nobody can finish it', async () => {
    const { names, topics, tries } = await run(answer(half), new Response('{}', { status: 429 }))
    expect([names, topics]).toEqual([['Moka pot'], ['hazard', 'history']])
    expect(tries).toEqual(['first partial answer cut short', 'second failed limit reached'])
  })
  it('is an error when there was not even a name', async () => {
    await expect(run(answer('{"na'), answer(''))).rejects.toThrow(/stopped before/)
  })
  it('asks only once when the answer is whole', async () => {
    const { asked, tries } = await run(answer(whole('Moka pot', 'history'), 'STOP'))
    expect([asked.length, tries]).toEqual([1, ['first ok']])
  })
})

import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { Fact, Identity } from '../shared/types.ts'
import { SCHEMA } from '../server/vision/answer.ts'
import { isDoubtful, judge } from '../server/vision/check.ts'
import { claude, complete } from '../server/vision/claude.ts'
import { service } from '../server/vision/index.ts'
import { mentions } from '../server/pictures.ts'
import { neighboursOf } from '../src/intel/kin.ts'
import { sharpness, SOFT } from '../src/vision/quality.ts'

const id = (name: string, more: Partial<Identity> = {}): Identity => ({ name, category: 'animal', kind: '', confidence: 0.95, couldAlsoBe: [], ...more })
const scores = (all: Record<string, number>, group = 'theropod dinosaur') => ({ group, candidates: Object.entries(all).map(([name, score]) => ({ name, score })) })

describe('second look', () => {
  it('is taken for poor pictures, low confidence and species, not for a clear product', () => {
    expect(isDoubtful(id('Nutella', { category: 'product', confidence: 0.97 }), false)).toBe(false)
    expect(isDoubtful(id('Nutella', { category: 'product', confidence: 0.97 }), true)).toBe(true)
    expect(isDoubtful(id('Lamp', { category: 'object', confidence: 0.7 }), false)).toBe(true)
    expect(isDoubtful(id('Velociraptor', { scientificName: 'Velociraptor mongoliensis' }), false)).toBe(true)
  })
  it('keeps a name that wins clearly', () => {
    expect(judge(id('Guanlong wucaiii'), scores({ Dilophosaurus: 0.15, Guanlong: 0.98, Proceratosaurus: 0.4 }))).toEqual({ kind: 'same', confidence: 0.98 })
  })
  it('stays at probably when the picture is poor, even if the name wins', () => {
    expect(judge(id('Dilophosaurus'), scores({ Dilophosaurus: 0.98, Guanlong: 0.4 }), true)).toEqual({ kind: 'unsure', won: true, couldAlsoBe: ['Guanlong'] })
  })
  it('replaces a name only when another wins clearly', () => {
    expect(judge(id('Velociraptor'), scores({ Velociraptor: 0.3, Guanlong: 0.95, Dilophosaurus: 0.5 }))).toMatchObject({ kind: 'different', name: 'Guanlong' })
    expect(judge(id('Velociraptor'), scores({ Velociraptor: 0.7, Deinonychus: 0.8 }))).toMatchObject({ kind: 'unsure' })
  })
  it('falls back to the broader group when nothing wins', () => {
    expect(judge(id('Velociraptor'), scores({ Velociraptor: 0.4, Cryolophosaurus: 0.95, Monolophosaurus: 0.9 }))).toEqual({
      kind: 'different', name: 'Theropod dinosaur', confidence: 0.7, couldAlsoBe: ['Cryolophosaurus', 'Monolophosaurus', 'Velociraptor'],
    })
  })
  it('names the group, not another species, when a poor picture disproves the first name', () => {
    expect(judge(id('Velociraptor'), scores({ Velociraptor: 0.2, Dilophosaurus: 0.95, Guanlong: 0.6 }), true)).toMatchObject({
      kind: 'different', name: 'Theropod dinosaur', couldAlsoBe: ['Dilophosaurus', 'Guanlong', 'Velociraptor'],
    })
  })
  it('does not change the name on an empty answer', () => {
    expect(judge(id('Fox', { couldAlsoBe: ['Coyote'] }), { candidates: [] })).toEqual({ kind: 'unsure', won: false, couldAlsoBe: ['Coyote'] })
  })
})

describe('picture quality', () => {
  const picture = (value: (x: number, y: number) => number) => {
    const out = new Uint8ClampedArray(80 * 80 * 4).fill(255)
    for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) out.fill(value(x, y), (y * 80 + x) * 4, (y * 80 + x) * 4 + 3)
    return out
  }
  it('tells fine detail from soft shading', () => {
    expect(sharpness(picture((x, y) => ((x >> 2) + (y >> 2)) % 2 * 200), 80, 80)).toBeGreaterThan(SOFT)
    expect(sharpness(picture((x) => 128 + 100 * Math.sin(x / 12)), 80, 80)).toBeLessThan(SOFT)
  })
})

describe('pictures and neighbours', () => {
  it('rejects a picture of something else from the same family', () => {
    expect(mentions('Thor action figures at Hasbro Exhibit', 'Thor Action Figure')).toBe(true)
    expect(mentions('Batman action figure', 'Thor Action Figure')).toBe(false)
  })
  it('puts the previous subject in the row when a neighbour is followed', () => {
    const row: Fact = { topic: 'peers', label: 'Alternatives', confidence: 0.6, value: { shape: 'peers', self: 40, peers: [{ name: 'Thor', value: 25 }, { name: 'Hulk', value: 30 }] } }
    const next = neighboursOf('Thor', [row], id('Captain America'), 'data:x')!
    expect(next.value).toMatchObject({ self: 25, peers: [{ name: 'Captain America', image: 'data:x', value: 40 }, { name: 'Hulk' }] })
    expect(neighboursOf('Thor', [{ ...row, source: { name: 'Shop' } }], id('x'), '')).toBeNull()
  })
})

describe('choosing the AI', () => {
  const before = { ...process.env }
  afterEach(() => { process.env = { ...before } })
  const keys = (env: Record<string, string>) => Object.assign(process.env, { GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', VISION_PROVIDER: '' }, env)

  it('follows VISION_PROVIDER, and otherwise whichever key exists', () => {
    keys({}); expect(service()).toBeNull()
    keys({ ANTHROPIC_API_KEY: 'a' }); expect(service()?.id).toBe('claude')
    keys({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'g' }); expect(service()?.id).toBe('gemini')
    keys({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'g', VISION_PROVIDER: 'claude' }); expect(service()?.id).toBe('claude')
  })
  it('makes every property required for Claude, in the same order', () => {
    const s = complete(SCHEMA)
    expect(s.required).toEqual(Object.keys(SCHEMA.properties))
    expect(s.properties.peers.items.required).toEqual(Object.keys(SCHEMA.properties.peers.items.properties))
  })
  it('streams an answer from the Claude API', async () => {
    let sent: any
    const server = createServer(async (req, res) => {
      let body = ''
      for await (const c of req) body += c
      sent = JSON.parse(body)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const say = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      say('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
      say('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      for (const text of ['{"name":', '"Fox"}']) say('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
      say('content_block_stop', { index: 0 })
      say('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } })
      say('message_stop', {})
      res.end()
    }).listen(0, '127.0.0.1')
    await new Promise((r) => server.once('listening', r))
    keys({ ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
    let got = ''
    for await (const t of claude.ask('claude-opus-5-6', { pictures: [{ data: 'AAAA', type: 'image/jpeg' }], text: 'What?', schema: SCHEMA }, new AbortController().signal)) got += t
    server.close()
    expect(got).toBe('{"name":"Fox"}')
    expect(sent.messages[0].content.map((c: any) => c.type)).toEqual(['image', 'text'])
    expect(sent.output_config.format.schema.additionalProperties).toBe(false)
    expect(sent.output_config.format.schema.required[0]).toBe('visible')
  })
})

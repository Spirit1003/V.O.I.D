import { createServer } from 'node:http'

/**
 * Speaks Gemini's streaming format. The model "busy" is always out of quota, to exercise the fallback.
 * The model "angry" sees somebody upset, and "blur" admits that it cannot tell.
 * The model "wrong" names the wrong thing first, and its second look finds the right one.
 */
export async function startMockGemini() {
  const seen = []
  const reply = {
    name: 'Moka pot', kind: 'stovetop coffee maker', category: 'object', aisle: 'other', confidence: 0.9, couldAlsoBe: ['Percolator'], brand: null,
    scientificName: null, wikipediaTitle: 'Moka pot', searchQuery: 'moka pot', sizeMetres: 0.2, sizeAxis: 'height',
    parts: [{ name: 'Lid', role: 'Opens', x: 420, y: 140 }, { name: 'Waist', role: 'Seals', x: 420, y: 540 }, { name: 'Boiler', role: 'Heats water', x: 420, y: 760 }],
    facts: [
      { topic: 'how', form: 'text', text: 'Pressure pushes hot water through the coffee.', confidence: 0.9 },
      { topic: 'hazard', form: 'risk', risk: 3, text: 'Hot water under pressure.', confidence: 0.8 },
    ],
    peers: [],
  }
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const model = /models\/([^:]+):/.exec(req.url)?.[1]
    seen.push({ model, key: req.headers['x-goog-api-key'], body: JSON.parse(body) })
    if (model === 'busy') return res.writeHead(429, { 'content-type': 'application/json' }).end('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}')
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const asked = JSON.parse(body).contents[0].parts.at(-1).text
    const text = JSON.stringify(
      asked.includes('Then score these names') ? { features: ['eight sides'], candidates: [{ name: 'Samovar', against: 'no tap', score: 0.2 }, { name: 'Moka pot', against: 'none', score: 0.95 }], group: 'coffee maker' }
        : asked.startsWith('Describe this') ? { ...reply, name: 'French press', parts: [], facts: [{ topic: 'simple', form: 'text', text: 'Steeps, then you push.', confidence: 0.9 }] }
        : model === 'angry' ? { ...reply, name: 'Hoodie', kind: 'sweatshirt', wikipediaTitle: 'Hoodie', searchQuery: 'hoodie', confidence: 0.95, couldAlsoBe: [], sizeMetres: 0.7, sizeAcross: 0.6, parts: [], facts: reply.facts.slice(0, 1), mood: { level: 3, signs: 'raised fist, lowered brows', advice: 'keep your distance and speak calmly' } }
        : model === 'blur' ? { ...reply, visible: 'A pale, soft shape', clear: false, name: '', facts: [], parts: [] }
        : model === 'wrong' && !asked.includes('A careful check') ? { ...reply, name: 'Samovar', wikipediaTitle: 'Samovar', confidence: 0.6, couldAlsoBe: ['Moka pot'], facts: [{ topic: 'care', form: 'text', text: 'Only true of a samovar.', confidence: 0.9 }] }
        : model === 'wrong' ? { ...reply, parts: [], peers: [{ name: 'French press', note: 'Fuller body', priceUsd: 25, wikipediaTitle: 'French press' }, { name: 'AeroPress', note: 'Cleaner', priceUsd: 40, wikipediaTitle: 'AeroPress' }, { name: 'Chemex', note: 'Filter', priceUsd: 45, wikipediaTitle: 'Chemex Coffeemaker' }] }
        : reply,
    )
    for (let i = 0; i < text.length; i += 90) {
      const last = i + 90 >= text.length
      res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: text.slice(i, i + 90) }] }, ...(last && { finishReason: 'STOP' }) }], ...(last && { usageMetadata: { promptTokenCount: 1800, candidatesTokenCount: 700, thoughtsTokenCount: 50 } }) })}\r\n\r\n`)
      await new Promise((r) => setTimeout(r, 35))
    }
    res.end()
  }).listen(0, '127.0.0.1')
  await new Promise((r) => server.on('listening', r))
  return { base: `http://127.0.0.1:${server.address().port}`, seen, stop: () => server.close() }
}

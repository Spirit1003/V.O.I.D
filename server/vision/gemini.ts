import { CutShort, listFrom, VisionError, type VisionService } from './model.ts'

const base = () => process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta'

export const gemini: VisionService = {
  id: 'gemini',
  name: 'Google Gemini',
  hasKey: () => !!process.env.GEMINI_API_KEY,
  models(careful) {
    const usual = listFrom(process.env.GEMINI_MODELS, 'gemini-3.5-flash-lite,gemini-3.1-flash-lite')
    // The stronger model has a small free allowance. When it is used up or busy, the usual ones take over.
    return careful ? [...new Set([...listFrom(process.env.GEMINI_CHECK_MODELS, 'gemini-3.8-flash'), ...usual])] : usual
  },
  async *ask(model, { pictures, text, schema, careful, spent }, signal) {
    const parts = [
      ...pictures.map((p) => ({ inlineData: { mimeType: p.type, data: p.data } })),
      { text },
    ]
    const res = await fetch(`${base()}/models/${model}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, thinkingConfig: { thinkingLevel: careful ? 'LOW' : 'MINIMAL' } },
      }),
      signal,
    })
    if (!res.ok || !res.body) {
      const body = await res.text()
      if (res.status === 400 && body.includes('API_KEY_INVALID')) throw new VisionError('bad-key', 'Google rejected the Gemini key.')
      if (res.status === 401 || res.status === 403) throw new VisionError('bad-key', 'This Gemini key is not allowed to use the model.')
      console.warn(`[gemini] ${model}: ${res.status} ${body.slice(0, 300)}`)
      throw res.status === 429
        ? new VisionError('quota', 'The free Gemini quota is used up for now.')
        : new VisionError('upstream', `Gemini answered with an error (${res.status}).`)
    }
    const decoder = new TextDecoder()
    let buffer = ''
    let ending: string | undefined
    const read = function* (line: string) {
      if (!line.startsWith('data:')) return
      const { candidates, usageMetadata: used } = JSON.parse(line.slice(5))
      if (used) spent?.({ in: used.promptTokenCount ?? 0, out: (used.candidatesTokenCount ?? 0) + (used.thoughtsTokenCount ?? 0) })
      const [candidate] = candidates ?? []
      ending = candidate?.finishReason ?? ending
      for (const part of candidate?.content?.parts ?? []) if (part.text && !part.thought) yield part.text as string
    }
    for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(bytes, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop()!
      for (const line of lines) yield* read(line)
    }
    yield* read(buffer)
    // The connection can close politely in the middle of an answer. Only this field tells.
    if (ending !== 'STOP') throw new CutShort('Gemini')
  },
}

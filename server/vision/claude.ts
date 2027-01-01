import Anthropic from '@anthropic-ai/sdk'
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema'
import { listFrom, VisionError, type VisionService } from './model.ts'

let client: Anthropic | null = null

export const claude: VisionService = {
  id: 'claude',
  name: 'Anthropic Claude',
  hasKey: () => !!process.env.ANTHROPIC_API_KEY,
  models: () => listFrom(process.env.CLAUDE_MODELS, 'claude-opus-5-6'),
  async *ask(model, { pictures, text, schema, careful, spent }, signal) {
    client ??= new Anthropic({ maxRetries: 1 })
    try {
      let sent = 0
      const stream = client.beta.messages.stream({
        model,
        max_tokens: 16_000,
        // If a safety filter wrongly declines a picture, Anthropic answers with another model in the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: careful ? 'medium' : 'low', format: betaJSONSchemaOutputFormat(complete(schema) as any) },
        messages: [{
          role: 'user',
          content: [
            ...pictures.map((p) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: p.type, data: p.data } })),
            { type: 'text', text },
          ],
        }],
      }, { signal })
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text
        if (event.type === 'message_start') sent = event.message.usage.input_tokens
        if (event.type !== 'message_delta') continue
        spent?.({ in: sent, out: event.usage.output_tokens })
        const why = event.delta.stop_reason
        if (why === 'refusal') throw new VisionError('unrecognised', 'Claude declined to describe this picture.')
        if (why === 'schema_enforcement_failed') throw new VisionError('upstream', 'Claude gave an answer that could not be read.')
      }
    } catch (error) {
      throw explain(error, model)
    }
  },
}

function explain(error: unknown, model: string) {
  if (error instanceof VisionError || error instanceof Anthropic.APIUserAbortError) return error
  if (error instanceof Anthropic.AuthenticationError) return new VisionError('bad-key', 'Anthropic rejected the Claude key.')
  if (error instanceof Anthropic.PermissionDeniedError) return new VisionError('bad-key', 'This Claude key is not allowed to use the model.')
  console.warn(`[claude] ${model}: ${(error as Error).message}`)
  if (error instanceof Anthropic.RateLimitError) return new VisionError('quota', 'The Claude rate limit is reached for now.')
  if (error instanceof Anthropic.APIError) return new VisionError('upstream', `Claude answered with an error (${error.status ?? 'no connection'}).`)
  return error
}

/**
 * Claude writes required properties before optional ones. Making all of them required keeps
 * the order in the schema, and with it the early name. Anything optional may be null instead.
 */
export function complete(schema: any): any {
  if (Array.isArray(schema)) return schema.map(complete)
  if (!schema || typeof schema !== 'object') return schema
  const out: any = { ...schema }
  for (const key of ['items', 'anyOf']) if (out[key]) out[key] = complete(out[key])
  if (out.properties) {
    out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, complete(v)]))
    out.required = Object.keys(out.properties)
  }
  return out
}

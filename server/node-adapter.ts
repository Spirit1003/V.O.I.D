import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { handle } from './handler.ts'

/** Lets the same fetch-style handler run inside Vite and the production server. */
export async function serveApi(req: IncomingMessage, res: ServerResponse) {
  const aborted = new AbortController()
  res.on('close', () => aborted.abort())
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const response = await handle(
    new Request(new URL(req.url!, 'http://localhost'), {
      method: req.method,
      headers: { 'content-type': req.headers['content-type'] ?? '' },
      body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
      signal: aborted.signal,
      duplex: 'half',
    } as RequestInit),
  )
  res.writeHead(response.status, Object.fromEntries(response.headers))
  if (!response.body) return void res.end()
  Readable.fromWeb(response.body as any).on('error', () => res.destroy()).pipe(res)
}

import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import { Readable } from 'node:stream'
import { handle } from './handler.ts'

/**
 * Only the app's own page may ask. Any other website open in the same browser can reach this computer too,
 * and would otherwise spend the viewer's key. A foreign host name means that a site poses as this computer.
 */
export function isOwnPage(headers: IncomingHttpHeaders) {
  const from = headers['sec-fetch-site']
  if (from && from !== 'same-origin' && from !== 'none') return false
  const host = (headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase()
  return host === 'localhost' || isIP(host) > 0 || host === process.env.HOST?.toLowerCase()
}

/** The file path in an address, or null when it cannot be read. */
export function pathIn(url = '/') {
  try {
    return decodeURIComponent(new URL(url, 'http://localhost').pathname)
  } catch {
    return null
  }
}

/** Lets the same fetch-style handler run inside Vite and the production server. */
export async function serveApi(req: IncomingMessage, res: ServerResponse) {
  if (!isOwnPage(req.headers)) return void res.writeHead(403, { 'content-type': 'application/json' }).end('{"message":"Only the V.O.I.D page itself may ask."}')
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

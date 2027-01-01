import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { topicLabel } from '../shared/topics.ts'
import type { Fact, PeerAxis, Value } from '../shared/types.ts'

/** Facts written by hand, standing in for the model. They have no source, so the app marks them as estimates. */
export const guess = (topic: string, value: Value, confidence: number, detail?: string): Fact => ({ topic, label: topicLabel(topic), value, confidence, detail })
export const text = (t: string): Value => ({ shape: 'text', text: t })
export const list = (...names: string[]): Value => ({ shape: 'list', items: names.map((name) => ({ name })) })
export const steps = (...items: string[]): Value => ({ shape: 'sequence', items })
export const risk = (at: number): Value => ({ shape: 'level', steps: ['Harmless', 'Low', 'Moderate', 'High', 'Deadly'], at, tone: 'status' })
/** Name, note, value on the axis, and exact article title, which is how its picture is found. */
export const peers = (all: [string, string, number | null, string][], axis?: PeerAxis, self?: number): Fact => ({
  topic: 'peers', label: axis ? 'Alternatives' : 'Close to it', confidence: 0.6,
  value: { shape: 'peers', axis, self, peers: all.map(([name, note, value, wikipediaTitle]) => ({ name, note, value: value ?? undefined, wikipediaTitle })) },
})
export const PRICE: PeerAxis = { label: 'price', unit: 'USD', better: 'low' }

/** Keeps a copy in `public/<folder>/img`, so it works without a connection. Copies already made are reused; delete them to refresh. */
export async function keep(url: string, folder: string, name: string) {
  const made = ['jpg', 'png'].map((ext) => `/${folder}/img/${name}.${ext}`).find((f) => existsSync(`public${f}`))
  if (made) return made
  const res = await fetch(url, { headers: { 'user-agent': 'VOID/0.1 (experimental object lookup; local use)' }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`${res.status} for ${url}`)
  const file = `/${folder}/img/${name}.${res.headers.get('content-type')?.includes('png') ? 'png' : 'jpg'}`
  await writeFile(`public${file}`, Buffer.from(await res.arrayBuffer()))
  return file
}

import { CATEGORIES } from '../../shared/topics.ts'
import type { Fact, Identity } from '../../shared/types.ts'
import { load, save } from '../intel/setup.ts'
import type { Look } from '../session.ts'
import { thumbnail } from '../vision/subject.ts'
import { type Dataset, SAMPLES } from './samples.ts'
import { recorded } from '../place.ts'

const KEY = 'void.sandbox.frozen'
/** Browsers give a site about 5 MB, and each picture takes some of it. */
const MOST = 12

export function frozen(): Dataset[] {
  const kept = load(KEY)
  return Array.isArray(kept) ? kept.flatMap((d) => readDataset(d) ?? []) : []
}

const object = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x)
/** Only pictures from a web address, from this site, or inside the file itself. */
const picture = (x: unknown) => (typeof x === 'string' && /^(https:\/\/|\/(?!\/)|data:image\/(webp|png|jpeg);)/.test(x) ? x : undefined)

/** An imported file can hold any text as a link. Only real web addresses are kept. */
const web = (x: unknown) => (typeof x === 'string' && /^https?:\/\//.test(x) ? x : undefined)

/** Reads a dataset from a file or from storage, or null when it is not one. */
export function readDataset(x: unknown): Dataset | null {
  if (!object(x) || !object(x.identity) || typeof x.identity.name !== 'string' || !Array.isArray(x.facts)) return null
  const facts = x.facts.filter((f): f is Fact => object(f) && typeof f.topic === 'string' && typeof f.label === 'string' && object(f.value) && typeof f.value.shape === 'string' && typeof f.confidence === 'number')
    .map((f) => (f.source ? { ...f, source: { name: String(f.source.name), url: web(f.source.url) } } : f))
  if (!facts.length) return null
  return {
    id: String(x.id ?? '').slice(0, 60) || `frozen-${Date.now()}`, label: String(x.label ?? x.identity.name).slice(0, 60), origin: x.origin === 'recorded' ? 'recorded' : 'frozen',
    made: /^\d{4}-\d\d-\d\d$/.test(x.made) ? x.made : new Date().toISOString().slice(0, 10),
    identity: { couldAlsoBe: [], kind: '', confidence: 0.5, ...x.identity, name: x.identity.name, category: x.identity.category in CATEGORIES ? x.identity.category : 'object' } as Identity, facts,
    views: Array.isArray(x.views) ? x.views.filter((v: any) => picture(v?.src)) : [], figure: object(x.figure) ? (x.figure as any) : null,
    photo: picture(x.photo), crop: object(x.crop) ? (x.crop as any) : undefined, whole: x.whole === true || undefined, credit: typeof x.credit === 'string' ? x.credit : undefined, creditUrl: web(x.creditUrl),
  }
}

/** Keeps a dataset for later. The oldest one makes room. False when the browser has no space left. */
export function keepFrozen(dataset: Dataset) {
  return save(KEY, [dataset, ...frozen().filter((d) => d.id !== dataset.id)].slice(0, MOST))
}
export const dropFrozen = (id: string) => save(KEY, frozen().filter((d) => d.id !== id))

/** The current look, exactly as it is known now. */
export function datasetOf({ identity, subject, facts, views, figure }: Look): Dataset | null {
  if (!identity || !subject || !facts.length) return null
  return {
    id: `frozen-${Date.now()}`, label: identity.name.slice(0, 60), origin: 'frozen', made: new Date().toISOString().slice(0, 10), identity,
    // Parts were placed in the whole frame, and only the object is kept.
    facts: facts.filter((f) => f.value.shape !== 'parts'), views, figure, whole: true, photo: subject.cutout.width > 8 ? thumbnail(subject, 420) : undefined,
  }
}

export async function openSample(id: string): Promise<Dataset> {
  const own = frozen().find((d) => d.id === id)
  if (own) return own
  if (!SAMPLES.some(([s]) => s === id)) throw new Error('This dataset no longer exists.')
  const found = readDataset(await recorded(`sandbox/${id}.json`).catch(() => null))
  if (!found) throw new Error(`The sample "${id}" could not be read.`)
  return found
}

import { momentsFrom, thinned } from '../../shared/moments.ts'
import type { Fact, Moment, Relation, Source } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'

const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php'
const WIKIDATA = 'https://www.wikidata.org/w/api.php'

export interface Article {
  title: string
  url: string
  extract: string
  image?: string
  qid?: string
}

interface PageResponse {
  query?: { pages: Record<string, any> }
}

const PAGE = {
  action: 'query', format: 'json', redirects: 1, prop: 'pageprops|extracts|pageimages|info',
  inprop: 'url', exintro: 1, explaintext: 1, exsentences: 10, exlimit: 1, piprop: 'thumbnail', pithumbsize: 900,
}

/** Finds an article by title, or by search when the title is missing or wrong. */
export async function findArticle(title: string | undefined, fallback: string): Promise<Article | null> {
  if (title) {
    const hit = toArticle(await getJson<PageResponse>(withParams(WIKIPEDIA, { ...PAGE, titles: title })))
    if (hit) return hit
  }
  return toArticle(
    await getJson<PageResponse>(withParams(WIKIPEDIA, { ...PAGE, generator: 'search', gsrsearch: fallback, gsrlimit: 1 })),
  )
}

function toArticle(res: PageResponse): Article | null {
  const page = Object.values(res.query?.pages ?? {})[0]
  if (!page || 'missing' in page || !page.extract || page.pageprops?.disambiguation !== undefined) return null
  return {
    title: page.title,
    url: page.fullurl,
    extract: tidy(page.extract),
    image: page.thumbnail?.source,
    qid: page.pageprops?.wikibase_item,
  }
}

/** Drops pronunciation guides and leftovers that read badly out of context. */
export function tidy(extract: string) {
  return extract
    .replace(/\s*\((?:[^()]|\([^()]*\))*(?:UK:|US:|pronounced|\[|listen|ⓘ|stylized)(?:[^()]|\([^()]*\))*\)/g, '')
    .replace(/\s*\([\s;,]*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.])/g, '$1')
    .trim()
}

const SENTENCE = /(?<=[a-z0-9)]\.)\s+(?=[A-Z])/

/** Dates in the introduction, each with its sentence and its source. */
export function introMoments({ extract, url }: Article): Fact[] {
  const source = { name: 'Wikipedia', url }
  // The first sentence says what it is, and is shown as that.
  const moments = thinned(momentsFrom(extract.split(SENTENCE).slice(1).join(' '), source), 6)
  return moments.length ? [{ topic: 'timeline', label: 'Through time', value: { shape: 'timeline', moments }, source, confidence: 0.9 }] : []
}

export function summaryFact(article: Article): Fact {
  const [first, ...rest] = article.extract.split(SENTENCE)
  return {
    topic: 'summary',
    label: 'What it is',
    value: { shape: 'text', text: first },
    detail: rest.slice(0, 2).join(' ') || undefined,
    source: { name: 'Wikipedia', url: article.url },
    confidence: 0.95,
  }
}

type Claims = Record<string, any[]>

export async function getClaims(qid: string): Promise<Claims> {
  const res = await getJson<any>(withParams(WIKIDATA, { action: 'wbgetentities', format: 'json', ids: qid, props: 'claims' }))
  return res.entities?.[qid]?.claims ?? {}
}

const best = (claims: Claims, prop: string) => {
  const live = (claims[prop] ?? []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue)
  const preferred = live.filter((c) => c.rank === 'preferred')
  return (preferred.length ? preferred : live).map((c) => c.mainsnak.datavalue.value)
}

/** A work can have a release date per country, and the earliest is the one that counts. */
const firstDate = (claims: Claims) => best(claims, 'P577').filter((v) => /^\+\d{4}/.test(v?.time ?? '')).sort((a, b) => (a.time < b.time ? -1 : 1))[0]

export const claimIds = (claims: Claims, prop: string): string[] => best(claims, prop).map((v) => v.id).filter(Boolean)
export const claimText = (claims: Claims, prop: string): string | undefined => best(claims, prop).find((v) => typeof v === 'string')

/** Unit item to [kind, factor to base unit]. An unlisted unit is skipped, never guessed. */
const UNITS: Record<string, ['m' | 'kg' | 'days' | 'km/h', number]> = {
  Q11573: ['m', 1], Q174728: ['m', 0.01], Q174789: ['m', 0.001], Q218593: ['m', 0.0254], Q3710: ['m', 0.3048],
  Q11570: ['kg', 1], Q41803: ['kg', 0.001], Q100995: ['kg', 0.45359237], Q191118: ['kg', 1000],
  Q577: ['days', 365.25], Q5151: ['days', 30.44], Q23387: ['days', 7], Q573: ['days', 1],
  Q180154: ['km/h', 1], Q182429: ['km/h', 3.6], Q211256: ['km/h', 1.609344],
}

function measure(claims: Claims, prop: string, kind: 'm' | 'kg' | 'days' | 'km/h'): number | undefined {
  for (const v of best(claims, prop)) {
    const unit = UNITS[String(v.unit).split('/').pop()!]
    if (unit?.[0] === kind) return Number(v.amount) * unit[1]
  }
}

export async function labels(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids)].slice(0, 50)
  if (!unique.length) return {}
  const res = await getJson<any>(
    withParams(WIKIDATA, { action: 'wbgetentities', format: 'json', ids: unique.join('|'), props: 'labels', languages: 'en' }),
  )
  return Object.fromEntries(unique.flatMap((id) => (res.entities?.[id]?.labels?.en ? [[id, res.entities[id].labels.en.value]] : [])))
}

/** Dated properties, in the words a timeline uses. */
const DATED: [string, string][] = [
  ['P575', 'Discovered'], ['P571', 'Created'], ['P577', 'First released'], ['P1619', 'Opened'], ['P606', 'First flight'], ['P729', 'Entered service'],
  ['P2669', 'Discontinued'], ['P730', 'Retired'], ['P576', 'Ended'],
]
/** Connections worth following, in the words that lead to the name. */
const CONNECTED: [string, string][] = [
  ['P84', 'architect'], ['P170', 'creator'], ['P57', 'director'], ['P86', 'composer'], ['P138', 'named after'], ['P144', 'based on'], ['P737', 'influenced by'],
  ['P127', 'owned by'], ['P179', 'part of the series'], ['P361', 'part of'], ['P155', 'came after'], ['P156', 'followed by'],
]
/** A year, unless Wikidata only knows the decade or the century. Anything before our era is left out. */
const yearOf = (v: any) => ((v?.precision ?? 11) >= 9 ? Number(/^\+(\d{4})-/.exec(v?.time ?? '')?.[1]) || undefined : undefined)

export function momentsIn(claims: Claims, source: Source, names: Record<string, string> = {}): Moment[] {
  const dated = DATED.flatMap(([prop, text]) => {
    const years = best(claims, prop).flatMap((v) => yearOf(v) ?? [])
    return years.length ? [{ year: Math.min(...years), text, source }] : []
  })
  const events = (claims.P793 ?? []).flatMap((c) => {
    const name = names[c.mainsnak?.datavalue?.value?.id]
    const year = yearOf((c.qualifiers?.P585 ?? c.qualifiers?.P580)?.[0]?.datavalue?.value)
    return name && year ? [{ year, text: sentenceCase(name), source }] : []
  })
  const seen = new Set<number>()
  // An opening is told rather than the paperwork of the same year.
  return [...events, ...dated.reverse()].filter((m) => !seen.has(m.year) && seen.add(m.year)).sort((a, b) => a.year - b.year)
}

export async function wikidataFacts(qid: string, claims: Claims): Promise<Fact[]> {
  const source: Source = { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${qid}` }
  const facts: Fact[] = []
  const add = (topic: string, label: string, value: Fact['value'], detail?: string) =>
    facts.push({ topic, label, value, detail, source, confidence: 0.9 })

  const makers = claimIds(claims, 'P176').slice(0, 2)
  const inventors = [...claimIds(claims, 'P61'), ...claimIds(claims, 'P287'), ...claimIds(claims, 'P84'), ...claimIds(claims, 'P170')].slice(0, 2)
  const styles = claimIds(claims, 'P149').slice(0, 2)
  const connected = CONNECTED.flatMap(([prop, how]) => claimIds(claims, prop).slice(0, 2).map((id) => ({ id, how }))).slice(0, 8)
  const where = best(claims, 'P625').find((v) => typeof v?.latitude === 'number')
  const around = where ? [...claimIds(claims, 'P131').slice(0, 1), ...claimIds(claims, 'P17').slice(0, 1)] : []
  const events = (claims.P793 ?? []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, 8)
  const materials = claimIds(claims, 'P186').slice(0, 6)
  const origin = claimIds(claims, 'P495').slice(0, 2)
  const uses = claimIds(claims, 'P366').slice(0, 4)
  // For an album or a song: who played, who produced, who released it.
  const performers = claimIds(claims, 'P175').slice(0, 3)
  const producers = claimIds(claims, 'P162').slice(0, 4)
  const publishers = performers.length ? claimIds(claims, 'P264').slice(0, 2) : []
  const names = await labels([...makers, ...inventors, ...materials, ...origin, ...uses, ...performers, ...producers, ...publishers, ...styles, ...connected.map((c) => c.id), ...around, ...events])
  const named = (ids: string[]) => ids.map((id) => names[id]).filter(Boolean).map(sentenceCase)

  const people = named(makers.length ? makers : inventors)
  if (people.length) add('maker', makers.length ? 'Made by' : claims.P662 ? 'Discovered by' : 'Designed by', { shape: 'text', text: people.join(', ') })
  if (named(performers).length) add('maker', 'By', { shape: 'text', text: named(performers).join(', ') })
  const credits = [...named(producers).map((n) => `${n} (producer)`), ...named(publishers).map((n) => `${n} (label)`)]
  if (credits.length) add('credits', 'Who made it', { shape: 'list', items: credits.map((name) => ({ name })) })
  if (named(materials).length) add('materials', 'Made of', { shape: 'list', items: named(materials).map((name) => ({ name })) })
  if (named(styles).length) add('style', 'Style', { shape: 'text', text: named(styles).join(', ') })
  if (named(origin).length) add('origin', 'From', { shape: 'text', text: named(origin).join(', ') })
  if (named(uses).length) add('use', 'Used for', { shape: 'list', items: named(uses).map((name) => ({ name })) })

  const year = Number(/^\+(\d{4})/.exec((best(claims, 'P571')[0] ?? firstDate(claims))?.time ?? '')?.[1])
  if (year) {
    const age = new Date().getFullYear() - year
    add('since', performers.length ? 'First released' : 'Around since', { shape: 'quantity', amount: year, unit: 'year' }, age > 1 ? `That is ${age} years ago.` : undefined)
  }

  const moments = momentsIn(claims, source, names)
  if (moments.length) add('timeline', 'Through time', { shape: 'timeline', moments })
  const relations: Relation[] = connected.flatMap(({ id, how }) => (names[id] ? [{ name: sentenceCase(names[id]), how }] : []))
  if (relations.length) add('related', 'Connected to', { shape: 'relations', items: relations })
  if (where) {
    const name = around.map((id) => names[id]).filter(Boolean).join(', ') || undefined
    add('place', 'Where it stands', { shape: 'point', lat: where.latitude, lon: where.longitude, name })
  }

  const height = measure(claims, 'P2048', 'm')
  const length = measure(claims, 'P2043', 'm')
  if (length ?? height) {
    add('size', length ? 'Length' : 'Height', { shape: 'size', metres: (length ?? height)!, axis: length ? 'length' : 'height' })
  }
  const mass = measure(claims, 'P2067', 'kg')
  if (mass) add('weight', 'Weight', { shape: 'quantity', ...niceMass(mass) })

  const typical = measure(claims, 'P2250', 'days')
  const record = measure(claims, 'P4214', 'days')
  if (typical ?? record) {
    add(
      'lifespan', typical ? 'Lifespan' : 'Longest recorded life',
      { shape: 'quantity', ...niceTime((typical ?? record)!) },
      typical && record && record > typical ? `The longest recorded life is ${round(record / 365.25)} years.` : undefined,
    )
  }
  const speed = measure(claims, 'P2052', 'km/h')
  if (speed) add('speed', 'Top speed', { shape: 'quantity', amount: round(speed), unit: 'km/h' })
  const gestation = measure(claims, 'P3063', 'days')
  if (gestation) add('gestation', 'Gestation', { shape: 'quantity', ...niceTime(gestation) })
  return facts
}

const round = (n: number) => Number(n.toPrecision(n >= 100 ? 3 : 2))
const niceMass = (kg: number) =>
  kg >= 1000 ? { amount: round(kg / 1000), unit: 'tonnes' } : kg < 1 ? { amount: round(kg * 1000), unit: 'g' } : { amount: round(kg), unit: 'kg' }
const niceTime = (days: number) =>
  days >= 365 ? { amount: round(days / 365.25), unit: 'years' } : days > 90 ? { amount: round(days / 30.44), unit: 'months' } : { amount: Math.round(days), unit: 'days' }
const sentenceCase = (s: string) => s[0].toUpperCase() + s.slice(1)

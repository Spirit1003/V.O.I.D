import type { Fact, Identity } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'

interface Offer { merchant: string; price: number; currency: string; condition: string; updated_t: number }
interface Listing { title: string; brand: string; offers?: Offer[] }

const BUNDLE = /\b(bundle|pack of|case of|\d+\s*-?\s*pack|lot of|replacement|set of|refurb|gasket|funnel)\b/i

/** UPCitemdb's keyless tier: 100 lookups a day, prices that can be old. */
export async function priceFacts(identity: Identity): Promise<Fact[]> {
  // The shop index has no accented letters.
  const query = (identity.searchQuery || identity.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const res = await getJson<{ items?: Listing[] }>(
    withParams('https://api.upcitemdb.com/prod/trial/search', { s: query, match_mode: 0, type: 'product' }), { timeout: 8000 },
  )
  const fact = summarisePrices(res.items ?? [], query)
  return fact ? [fact] : []
}

export function summarisePrices(items: Listing[], query: string, now = Date.now()): Fact | null {
  const wanted = query.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
  const offers = items
    .filter((i) => !BUNDLE.test(i.title) && wanted.every((w) => i.title.toLowerCase().includes(w)))
    .flatMap((i) => i.offers ?? [])
    .filter((o) => o.price > 0 && (!o.currency || o.currency === 'USD') && !/used|refurb/i.test(o.condition ?? ''))
    .sort((a, b) => a.price - b.price)
  if (offers.length < 2) return null
  // The middle half, so one mispriced listing cannot set the range.
  const at = (q: number) => offers[Math.round((offers.length - 1) * q)].price
  const [low, high] = [at(0.25), at(0.75)]
  const latest = Math.max(...offers.map((o) => o.updated_t ?? 0)) * 1000
  const years = (now - latest) / 31_557_600_000
  const shops = [...new Set(offers.map((o) => o.merchant))].slice(0, 3).join(', ')
  const when = new Date(latest).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  return {
    topic: 'price',
    // What shops ask, which is not what something sells for.
    label: years > 1 ? `Asking price in ${new Date(latest).getFullYear()}` : 'Asking price',
    value: high - low < 0.5 ? { shape: 'quantity', amount: low, unit: 'USD' } : { shape: 'range', low, high, unit: 'USD' },
    detail: `From ${offers.length} listings at ${shops}. Last seen ${when}${years > 1 ? ', so expect it to have changed' : ''}.`,
    source: { name: 'UPCitemdb', url: withParams('https://www.upcitemdb.com/query', { s: query, type: 2 }) },
    confidence: years > 1 ? 0.55 : 0.85,
    asOf: new Date(latest).toISOString().slice(0, 10),
  }
}

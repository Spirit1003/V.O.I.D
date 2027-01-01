import type { Fact, Identity, Measured, Peer, PeerAxis } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'

const FIELDS = 'code,product_name,brands,quantity,nutriscore_grade,nova_group,ingredients_text,ingredients_text_en,allergens,categories,nutriments,image_front_url,unique_scans_n'

interface Item {
  code: string
  product_name?: string
  brands?: string[] | string
  nutriscore_grade?: string
  nova_group?: number
  ingredients_text?: string
  ingredients_text_en?: string
  allergens?: string[]
  categories?: string[]
  nutriments?: Record<string, number>
  image_front_url?: string
  unique_scans_n?: number
}

const search = async (q: string, params: Record<string, string | number> = {}) =>
  (await getJson<{ hits?: Item[] }>(
    withParams('https://search.openfoodfacts.org/search', { q, page_size: 24, fields: FIELDS, langs: 'en', ...params }),
  )).hits ?? []

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter((w) => w.length > 2)
const brandOf = (item: Item) => {
  const first = Array.isArray(item.brands) ? item.brands[0] : item.brands?.split(',')[0]
  return first?.replace(/^\w\w:/, '').replace(/-/g, ' ').trim() ?? ''
}

/** Of the entries that match by name, the most complete one is the most useful one. */
export function pickItem(items: Item[], query: string): Item | undefined {
  const wanted = words(query)
  const scored = items
    .map((item) => {
      const have = new Set(words(`${item.product_name ?? ''} ${brandOf(item)}`))
      const overlap = wanted.filter((w) => have.has(w)).length / Math.max(1, wanted.length)
      const extra = Math.max(0, have.size - wanted.length) * 0.05
      const complete =
        (item.nutriments?.['sugars_100g'] !== undefined ? 0.2 : 0) + (item.ingredients_text_en ? 0.2 : 0) +
        (/^[a-e]$/.test(item.nutriscore_grade ?? '') ? 0.1 : 0) + (item.nova_group ? 0.05 : 0)
      return { item, overlap, score: overlap + complete - extra }
    })
    .filter((s) => s.overlap >= 0.5)
    .sort((a, b) => b.score - a.score)
  return scored[0]?.item
}

/** Splits on commas outside brackets and keeps a stated percentage. */
export function parseIngredients(text: string): { name: string; share?: number }[] {
  const out: string[] = []
  let depth = 0
  let current = ''
  for (const c of text) {
    if ('([{'.includes(c)) depth++
    if (')]}'.includes(c)) depth = Math.max(0, depth - 1)
    if ((c === ',' || c === ';' || c === '.') && depth === 0 && !/\d$/.test(current)) {
      out.push(current)
      current = ''
    } else current += c
  }
  out.push(current)
  return out
    .map((raw) => {
      const share = /(\d+(?:[.,]\d+)?)\s*%/.exec(raw)?.[1]
      const name = raw.replace(/[([{:].*$/, '').replace(/\bas\s.*$/i, '').replace(/\d+(?:[.,]\d+)?\s*%/, '').replace(/[*_]/g, '').trim()
      return { name: name && name[0].toUpperCase() + name.slice(1).toLowerCase(), share: share ? Number(share.replace(',', '.')) : undefined }
    })
    .filter((i) => i.name && i.name.length < 40)
    .slice(0, 9)
}

/** UK front-of-pack thresholds for "high", per 100 g. */
const CONCERNS: { key: string; high: number; axis: PeerAxis }[] = [
  { key: 'sugars_100g', high: 22.5, axis: { topic: 'sugar', label: 'sugar', unit: 'g', better: 'low' } },
  { key: 'saturated-fat_100g', high: 5, axis: { label: 'saturated fat', unit: 'g', better: 'low' } },
  { key: 'salt_100g', high: 1.5, axis: { label: 'salt', unit: 'g', better: 'low' } },
]

/** The published limits behind the red, amber and green labels on British food: low and high per 100 g, then per 100 ml for drinks. */
const LIGHTS: { key: string; name: string; food: [number, number]; drink: [number, number] }[] = [
  { key: 'fat_100g', name: 'Fat', food: [3, 17.5], drink: [1.5, 8.75] },
  { key: 'saturated-fat_100g', name: 'Saturated fat', food: [1.5, 5], drink: [0.75, 2.5] },
  { key: 'sugars_100g', name: 'Sugar', food: [5, 22.5], drink: [2.5, 11.25] },
  { key: 'salt_100g', name: 'Salt', food: [0.3, 1.5], drink: [0.3, 0.75] },
]

export function nutrientBars(nutriments: Record<string, number>, drink: boolean): Measured[] {
  return LIGHTS.flatMap(({ key, name, food, drink: liquid }) => {
    const amount = nutriments[key]
    const [low, high] = drink ? liquid : food
    // More than 100 g in 100 g is a typing mistake in the database.
    return typeof amount === 'number' && amount >= 0 && amount <= 100 ? [{ name, amount: Math.round(amount * 100) / 100, unit: 'g', low, high }] : []
  })
}

/** Alternatives are compared on whatever this product is worst at. */
export function pickConcern(nutriments: Record<string, number>) {
  return CONCERNS
    .filter((c) => nutriments[c.key] !== undefined)
    .sort((a, b) => nutriments[b.key] / b.high - nutriments[a.key] / a.high)[0]
}

export async function foodFacts(identity: Identity): Promise<Fact[]> {
  const query = identity.searchQuery || identity.name
  const item = identity.code ? (await search(`code:"${identity.code}"`))[0] : pickItem(await search(query), query)
  if (!item) return []
  const source = { name: 'Open Food Facts', url: `https://world.openfoodfacts.org/product/${item.code}` }
  const facts: Fact[] = []
  const add = (topic: string, label: string, value: Fact['value'], detail?: string) =>
    facts.push({ topic, label, value, detail, source, confidence: 0.9 })

  const text = item.ingredients_text_en || item.ingredients_text
  if (text) add('ingredients', 'Ingredients', { shape: 'list', items: parseIngredients(text) }, 'Listed by weight, most first.')
  const allergens = (item.allergens ?? []).filter((t) => t.startsWith('en:')).map((t) => ({ name: capital(t.slice(3).replace(/-/g, ' ')) }))
  if (allergens.length) add('allergens', 'Allergens', { shape: 'list', items: allergens })
  const grade = 'abcde'.indexOf(item.nutriscore_grade || '?')
  if (grade >= 0) {
    add('nutrition', 'Nutri-Score', { shape: 'level', steps: ['A', 'B', 'C', 'D', 'E'], at: grade, tone: 'status' }, 'A is the best nutritional quality for its kind, E the poorest.')
  }
  if (item.nova_group) {
    add('processing', 'Processing', {
      shape: 'level', steps: ['Unprocessed', 'Kitchen ingredient', 'Processed', 'Ultra-processed'], at: item.nova_group - 1, tone: 'neutral',
    }, 'NOVA classification of how far food is from its original form.')
  }
  const n = item.nutriments ?? {}
  if (n['sugars_100g'] !== undefined) {
    add('sugar', 'Sugar per 100 g', { shape: 'quantity', amount: round(n['sugars_100g']), unit: 'g' }, `About ${Math.round(n['sugars_100g'] / 4)} teaspoons in every 100 g.`)
  }
  if (n['energy-kcal_100g'] !== undefined) add('energy', 'Energy per 100 g', { shape: 'quantity', amount: Math.round(n['energy-kcal_100g']), unit: 'kcal' })

  const drink = !!item.categories?.includes('en:beverages')
  const bars = nutrientBars(n, drink)
  if (bars.length >= 3) {
    add('nutrients', drink ? 'In 100 ml' : 'In 100 g', { shape: 'bars', bars, basis: drink ? 'per 100 ml' : 'per 100 g' }, 'Low, medium and high follow the limits of the UK Food Standards Agency for labels on the front of packs.')
  }

  const shelf = await peers(item).catch(() => null)
  if (shelf) facts.push({ ...shelf, source })
  return facts
}

async function peers(item: Item): Promise<Fact | null> {
  const concern = pickConcern(item.nutriments ?? {})
  // Tags run from general to specific, so the last English one is the closest shelf.
  const shelf = (item.categories ?? []).filter((t) => /^en:[a-z-]+$/.test(t)).at(-1)
  if (!concern || !shelf) return null
  const own = brandOf(item).toLowerCase()
  const ownName = (item.product_name ?? '').toLowerCase()
  const seen = new Set([own])
  const found: Peer[] = []
  for (const hit of await search(`categories:"${shelf}"`, { page_size: 60, sort_by: '-unique_scans_n' })) {
    const brand = brandOf(hit)
    const value = hit.nutriments?.[concern.key]
    const title = hit.product_name ?? ''
    if (!brand || !title || value === undefined || !hit.image_front_url) continue
    if (seen.has(brand.toLowerCase()) || title.toLowerCase().includes(ownName) || /[^\x20-\x7eÀ-ÿ]/.test(title)) continue
    seen.add(brand.toLowerCase())
    found.push({
      name: title.toLowerCase().includes(brand.toLowerCase()) ? title : `${capital(brand)} ${title}`,
      image: hit.image_front_url, value: round(value), code: hit.code, url: `https://world.openfoodfacts.org/product/${hit.code}`,
    })
    if (found.length === 6) break
  }
  if (found.length < 2) return null
  return {
    topic: 'peers', label: 'On the same shelf', confidence: 0.85,
    value: { shape: 'peers', axis: concern.axis, self: round(item.nutriments![concern.key]), peers: found },
  }
}

const round = (n: number) => Math.round(n * 10) / 10
const capital = (s: string) => s && s[0].toUpperCase() + s.slice(1)

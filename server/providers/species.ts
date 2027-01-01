import type { Fact } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'
import { animalSounds } from './recordings.ts'

const IUCN = ['LC', 'NT', 'VU', 'EN', 'CR', 'EW', 'EX']
const IUCN_STEPS = ['Least concern', 'Near threatened', 'Vulnerable', 'Endangered', 'Critically endangered', 'Extinct in the wild', 'Extinct']

/** GBIF: range map and Red List status. */
export async function gbifFacts(scientificName: string): Promise<Fact[]> {
  const match = await getJson<any>(withParams('https://api.gbif.org/v1/species/match', { name: scientificName, kingdom: 'Animalia' }))
  if (!match.usageKey || match.matchType === 'NONE' || match.matchType === 'HIGHERRANK') return []
  const key = match.speciesKey ?? match.usageKey
  const source = { name: 'GBIF', url: `https://www.gbif.org/species/${key}` }

  const [status, count] = await Promise.all([
    getJson<any>(`https://api.gbif.org/v1/species/${key}/iucnRedListCategory`).catch(() => null),
    getJson<any>(withParams('https://api.gbif.org/v1/occurrence/search', { taxonKey: key, limit: 0 })).catch(() => null),
  ])

  const tile = (x: number) =>
    withParams(`https://api.gbif.org/v2/map/occurrence/density/0/${x}/0@2x.png`, {
      srs: 'EPSG:4326', taxonKey: key, bin: 'hex', hexPerTile: 70, style: 'classic.poly',
    })
  const facts: Fact[] = [{
    topic: 'range',
    label: 'Where it lives',
    value: { shape: 'places', tiles: [tile(0), tile(1)], count: count?.count },
    detail: 'Each mark is a place where someone has recorded one. Gaps can mean nobody was looking.',
    source,
    confidence: 0.95,
  }]
  const at = IUCN.indexOf(status?.code)
  if (at >= 0) {
    facts.push({
      topic: 'status',
      label: 'Conservation',
      value: { shape: 'level', steps: IUCN_STEPS, at, tone: 'status' },
      source: { name: 'IUCN Red List via GBIF', url: status.iucnTaxonID ? `https://apiv3.iucnredlist.org/api/v3/taxonredirect/${status.iucnTaxonID}` : source.url },
      confidence: 0.98,
    })
  }
  return facts
}

/** iNaturalist: family tree in plain language, and openly licensed photographs. */
export async function inaturalistFacts(scientificName: string): Promise<Fact[]> {
  const found = await getJson<any>(withParams('https://api.inaturalist.org/v1/taxa', { q: scientificName, per_page: 10, is_active: 'true' }))
  // Searching a species also returns its genus and subspecies, so the name has to match exactly.
  const id = found.results?.find((t: any) => t.name.toLowerCase() === scientificName.toLowerCase())?.id
  if (!id) return []
  const taxon = (await getJson<any>(`https://api.inaturalist.org/v1/taxa/${id}`)).results?.[0]
  if (!taxon) return []
  const source = { name: 'iNaturalist', url: `https://www.inaturalist.org/taxa/${id}` }
  const facts: Fact[] = []

  const ranks = ['class', 'order', 'family', 'genus']
  const chain = ranks.flatMap((rank) => {
    const step = taxon.ancestors?.find((a: any) => a.rank === rank)
    return step ? [step.preferred_common_name || step.name] : []
  })
  if (chain.length > 1) {
    facts.push({
      topic: 'lineage', label: 'Family', value: { shape: 'sequence', items: [...new Set([...chain, taxon.preferred_common_name || taxon.name])] },
      detail: `Scientific name: ${taxon.name}.`, source, confidence: 0.96,
    })
  }
  const images = (taxon.taxon_photos ?? [])
    .map((p: any) => p.photo)
    .filter((p: any) => p?.license_code && p.medium_url)
    .slice(0, 3)
    .map((p: any) => ({ src: p.medium_url, credit: p.attribution, href: `https://www.inaturalist.org/photos/${p.id}` }))
  if (images.length) facts.push({ topic: 'photos', label: 'In the wild', value: { shape: 'media', images }, source, confidence: 0.95 })
  facts.push(...await animalSounds(id, source).catch(() => []))
  return facts
}

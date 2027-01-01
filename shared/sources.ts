import type { Fact } from './types.ts'

/**
 * How far each source can be relied on, 0 to 1, and under what terms its data may be used.
 * This is about the source. How surely a record belongs to the object is `Fact.confidence`, how surely the
 * object was recognised is `Identity.confidence`, and how old the data is comes from `Fact.asOf`.
 */
export const SOURCES: Record<string, { reliability: number; licence: string }> = {
  Wikipedia: { reliability: 0.85, licence: 'CC BY-SA 4.0' },
  Wikidata: { reliability: 0.85, licence: 'CC0' },
  'Wikimedia Commons': { reliability: 0.85, licence: 'free licence, see credit' },
  GBIF: { reliability: 0.95, licence: 'free, by dataset' },
  'IUCN Red List via GBIF': { reliability: 0.98, licence: 'free for non-commercial use' },
  iNaturalist: { reliability: 0.88, licence: 'by contributor, often non-commercial' },
  'Open Food Facts': { reliability: 0.85, licence: 'ODbL' },
  PubChem: { reliability: 0.95, licence: 'public domain' },
  UPCitemdb: { reliability: 0.6, licence: 'shown with link' },
  'Apple Music': { reliability: 0.95, licence: 'extracts for promotion only' },
  Deezer: { reliability: 0.92, licence: 'extracts for promotion only' },
  MusicBrainz: { reliability: 0.88, licence: 'CC0' },
}
/** A database nobody has rated yet, and what a model says without any source. */
const UNRATED = 0.8
export const ESTIMATE = 0.55

export const reliabilityOf = ({ source }: Pick<Fact, 'source'>) => (source ? SOURCES[source.name]?.reliability ?? UNRATED : ESTIMATE)

const YEAR = 31_557_600_000
/** 1 for what does not age. A price loses half its worth every year. */
export function freshnessOf({ topic, asOf }: Pick<Fact, 'topic' | 'asOf'>, now = Date.now()) {
  if (topic !== 'price' || !asOf) return 1
  return 0.5 ** Math.max(0, (now - Date.parse(asOf)) / YEAR)
}

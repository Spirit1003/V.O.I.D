import type { Api, Fact, Figure, Identity, View } from '../shared/types.ts'
import { borrowed, retrievedOn } from './net.ts'
import { mentions, viewsOf } from './pictures.ts'
import { foodFacts } from './providers/catalogue.ts'
import { chemistryFacts } from './providers/chemistry.ts'
import { iconFigure, speciesFigure } from './providers/figures.ts'
import { appleMusic, deezer, type Found, musicBrainz } from './providers/music.ts'
import { priceFacts } from './providers/prices.ts'
import { commonsRecording } from './providers/recordings.ts'
import { gbifFacts, inaturalistFacts } from './providers/species.ts'
import { claimIds, claimText, findArticle, getClaims, introMoments, labels, summaryFact, wikidataFacts } from './providers/wikimedia.ts'
import { type Emit, reported } from './report.ts'

export type { Emit } from './report.ts'

interface Out {
  facts: (facts: Fact[]) => void
  views: (views: View[]) => void
  figure: (figure: Figure | null) => void
  /** Asks another source that this one points to. It reports for itself. */
  open: (api: Api, find: () => Promise<Fact[]>) => void
}

interface Provider extends Api {
  when: (identity: Identity) => boolean
  /** Only asked when the viewer's own picture does not show the whole shape. */
  shape?: boolean
  run: (identity: Identity, out: Out) => Promise<void>
}

const isMusic = (i: Identity) => i.category === 'music'
const isAnimal = (i: Identity) => i.category === 'animal' && !!i.scientificName
// Searching an encyclopedia for one shop item finds the wrong article more often than the right one.
// And nothing about people in general, or pictures of strangers, helps with the person in front of you.
const inEncyclopedia = (i: Identity) => !i.code && i.category !== 'person'
const articleOf = (i: Identity) => findArticle(i.wikipediaTitle, i.scientificName || (isMusic(i) && i.brand ? `${i.name} ${i.brand}` : i.name))
const both = (found: Found | null, out: Out) => {
  if (!found) return
  out.facts(found.facts)
  out.views(found.views)
}

/** An article is about this thing when one of the two names contains the other. A search can return anything. */
const about = (title: string, { name, scientificName }: Identity) => {
  const bare = title.replace(/\s*\(.*\)$/, '')
  return mentions(bare, name) || mentions(name, bare) || (!!scientificName && mentions(bare, scientificName))
}

/** For "headlight of a Porsche 911", an article about the car describes the owner and not the part. */
export function isOwner(title: string, name: string) {
  const [, part, owner] = /^(.+?) (?:of|from|on) (?:an? |the )(.+)$/i.exec(name) ?? []
  const bare = title.replace(/\s*\(.*\)$/, '')
  return !!owner && mentions(owner, bare) && !mentions(part, bare)
}

/**
 * Sources that are only worth asking when Wikidata knows their number for this very thing. That makes them exact,
 * spares everything else a pointless request, and needs no category: whatever has a PubChem number is a substance.
 */
const LINKED: (Api & { property: string; find: (value: string) => Promise<Fact[]> })[] = [
  { id: 'pubchem', name: 'PubChem', gives: 'Molecule, hazard label', property: 'P662', find: chemistryFacts },
  { id: 'commons-film', name: 'Wikimedia Commons', gives: 'Film', property: 'P10', find: (file) => commonsRecording('film', file) },
  { id: 'commons-sound', name: 'Wikimedia Commons', gives: 'Sound', property: 'P51', find: (file) => commonsRecording('sounds', file) },
]

const PROVIDERS: Provider[] = [
  {
    id: 'wikipedia', name: 'Wikipedia', gives: 'What it is', when: inEncyclopedia,
    async run(identity, out) {
      const article = await articleOf(identity)
      if (!article) return
      const owner = isOwner(article.title, identity.name)
      // A search can land on something else, and its history would then be told as that of the object.
      out.facts([{ ...summaryFact(article), ...(owner && { label: 'What it belongs to' }) }, ...(!owner && about(article.title, identity) ? introMoments(article) : [])])
    },
  },
  {
    id: 'wikidata', name: 'Wikidata', gives: 'Maker, dates, materials, size', when: inEncyclopedia,
    async run(identity, out) {
      const article = await borrowed(() => articleOf(identity))
      // Its size, weight and speed would be read as those of the part.
      if (!article?.qid || isOwner(article.title, identity.name)) return
      const claims = await getClaims(article.qid)
      for (const { property, find, ...api } of LINKED) {
        const value = claimText(claims, property)
        if (value) out.open(api, () => find(value))
      }
      out.facts(await wikidataFacts(article.qid, claims))
    },
  },
  {
    // A sleeve is under copyright, so the music services have it and Commons does not.
    id: 'commons', name: 'Wikimedia Commons', gives: 'More pictures of it', when: (i) => inEncyclopedia(i) && !isMusic(i),
    async run(identity, out) {
      const article = await borrowed(() => articleOf(identity))
      out.views(await viewsOf(identity.name, article && about(article.title, identity) ? article.title : null))
    },
  },
  { id: 'gbif', name: 'GBIF', gives: 'Where it lives, conservation', when: isAnimal, run: async (i, out) => out.facts(await gbifFacts(i.scientificName!)) },
  { id: 'inaturalist', name: 'iNaturalist', gives: 'Family tree, photos', when: isAnimal, run: async (i, out) => out.facts(await inaturalistFacts(i.scientificName!)) },
  {
    id: 'openfoodfacts', name: 'Open Food Facts', gives: 'Ingredients, nutrition, alternatives',
    when: (i) => i.category === 'product' && (i.aisle ?? 'food') === 'food',
    run: async (i, out) => out.facts(await foodFacts(i)),
  },
  { id: 'upcitemdb', name: 'UPCitemdb', gives: 'Prices', when: (i) => i.category === 'product', run: async (i, out) => out.facts(await priceFacts(i)) },
  { id: 'applemusic', name: 'Apple Music', gives: 'Songs to play, sleeve', when: isMusic, run: async (i, out) => both(await appleMusic(i), out) },
  { id: 'deezer', name: 'Deezer', gives: 'Songs to play, sleeve', when: isMusic, run: async (i, out) => both(await deezer(i), out) },
  { id: 'musicbrainz', name: 'MusicBrainz', gives: 'Editions, credits, samples', when: isMusic, run: (i, out) => musicBrainz(i, out.facts) },
  { id: 'phylopic', name: 'PhyloPic', gives: 'Shape for the size', shape: true, when: isAnimal, run: async (i, out) => out.figure(await speciesFigure(i.scientificName!)) },
  { id: 'iconify', name: 'Iconify', gives: 'Shape for the size', shape: true, when: (i) => ['object', 'product'].includes(i.category), run: async (i, out) => out.figure(await iconFigure(i)) },
]

/** Asks every relevant source at once. One failing or slow source never holds up another. */
export async function retrieve(identity: Identity, emit: Emit, since = performance.now(), needsShape = false) {
  const ms = () => Math.round(performance.now() - since)
  const opened: Promise<void>[] = []
  const send = (facts: Fact[]) => {
    if (facts.length) emit({ t: 'facts', facts: facts.map((f) => ({ ...f, retrieved: f.retrieved ?? retrievedOn() })), ms: ms() })
    return facts.length > 0
  }
  await Promise.all(PROVIDERS.filter((p) => p.when(identity) && (needsShape || !p.shape)).map(({ id, name, gives, run }) => reported({ id, name, gives }, emit, since, async () => {
    let any = false
    await run(identity, {
      facts(facts) { any = send(facts) || any },
      open(api, find) { opened.push(reported(api, emit, since, async () => send(await find()))) },
      views(views) { if (views.length) { any = true; emit({ t: 'views', views, ms: ms() }) } },
      figure(figure) { if (figure) { any = true; emit({ t: 'figure', figure, ms: ms() }) } },
    })
    return any
  })))
  await Promise.all(opened)
}

/** Wikidata classes for a trademark and a brand. */
const BRANDS = new Set(['Q167270', 'Q431289'])
/** Album, studio album, live album, compilation, EP, single, song. */
const WORKS = new Set(['Q482994', 'Q208569', 'Q209939', 'Q222910', 'Q169930', 'Q134556', 'Q7366', 'Q105543609'])

/** Turns a typed or tapped name into an identity using Wikidata alone, with no model call. */
export async function identifyByName(name: string, hint?: Identity['category'], code?: string): Promise<Identity | null> {
  // A barcode is already an exact answer.
  if (code) return { name, category: 'product', kind: '', aisle: 'food', confidence: 1, couldAlsoBe: [], searchQuery: name, code }
  const article = await findArticle(name, name).catch(() => null)
  const claims = article?.qid ? await getClaims(article.qid).catch(() => ({})) : {}
  const scientificName = claimText(claims, 'P225')
  const kinds = claimIds(claims, 'P31')
  const isBrand = kinds.some((id) => BRANDS.has(id))
  const isWork = kinds.some((id) => WORKS.has(id))
  const [performer] = isWork ? claimIds(claims, 'P175') : []
  const artist = performer && (await labels([performer]).catch(() => ({}) as Record<string, string>))[performer]
  if (!article && !hint) return null
  const category = scientificName ? 'animal' : isWork ? 'music' : (hint ?? (isBrand ? 'product' : 'object'))
  // A product name is more exact than the article a search happened to find.
  const trusted = article && ((category !== 'product' && (category !== 'music' || isWork)) || article.title.toLowerCase() === name.toLowerCase())
  return {
    name: trusted ? article.title : name,
    category,
    kind: scientificName ?? (isBrand ? 'brand' : artist ? `music by ${artist}` : ''),
    brand: artist || undefined,
    confidence: 1,
    couldAlsoBe: [],
    scientificName,
    wikipediaTitle: article?.title,
    searchQuery: name,
    image: article?.image,
  }
}

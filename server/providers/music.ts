import type { Fact, Identity, View } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Without "(Remastered)", "[Deluxe]" and "- Single", which say nothing about which work it is. */
const core = (title: string) => plain(title.replace(/[([].*?[)\]]/g, ' ').replace(/ - (single|ep)$/i, '')) || plain(title)
const OTHER_VERSION = /\b(live|tribute|karaoke|cover|covers|instrumental|remix|remixes|made famous)\b/i

/** "Thriller by Michael Jackson" is how a neighbour is written, and the artist is then known. */
export function workOf({ name, brand }: Pick<Identity, 'name' | 'brand'>) {
  const [, title, by] = / by /.test(name) ? /^(.+) by (.+)$/.exec(name) ?? [] : []
  const bare = (title ?? name).replace(/\s*\((?:[^)]*\s)?(?:album|song|EP|single)\)$/i, '')
  return { title: bare, artist: brand ?? by }
}

/** The right work first, then its plainest edition. Null rather than somebody else's record. */
export function pickWork<T>(found: T[], read: (item: T) => { title: string; artist: string; bonus?: number }, title: string, artist?: string): T | null {
  const wanted = core(title)
  const by = artist ? plain(artist) : ''
  const scored = found.flatMap((item) => {
    const it = read(item)
    const [name, who] = [core(it.title), plain(it.artist)]
    if (by && !who.includes(by) && !by.includes(who)) return []
    const same = name === wanted
    // Without an artist, only the exact title is safe.
    if (!same && !(by && ` ${name} `.includes(` ${wanted} `))) return []
    const other = OTHER_VERSION.test(it.title) && !OTHER_VERSION.test(title)
    return [{ item, score: (same ? 2 : 1) - (other ? 1.5 : 0) - it.title.length / 400 + (it.bonus ?? 0) }]
  }).sort((a, b) => b.score - a.score)
  return scored[0]?.score > 0 ? scored[0].item : null
}

export interface Found { facts: Fact[]; views: View[] }
const sleeve = (src: string, credit: string, href: string): View => ({ src, credit, href, caption: 'The sleeve', exact: true, whole: true })

/** Apple's open search: the songs of an album, each with a 30 second extract. */
export async function appleMusic(identity: Identity): Promise<Found | null> {
  const { title, artist } = workOf(identity)
  const find = (entity: string) => getJson<any>(withParams('https://itunes.apple.com/search', { term: [artist, title].filter(Boolean).join(' '), entity, media: 'music', limit: 40 }))
  const read = (r: any) => ({ title: r.collectionName ?? '', artist: r.artistName ?? '' })
  // Its album search misses some famous records that its song search finds.
  let album: any = pickWork((await find('album')).results ?? [], read, title, artist)
  if (!album) {
    const songs = ((await find('song')).results ?? []) as any[]
    album = pickWork(songs, read, title, artist) ?? pickWork(songs, (r) => ({ ...read(r), title: r.trackName ?? '' }), title, artist)
  }
  if (!album) return null
  const { results = [] } = await getJson<any>(withParams('https://itunes.apple.com/lookup', { id: album.collectionId, entity: 'song' }))
  const [about, songs] = [results.find((r: any) => r.wrapperType === 'collection') ?? album, results.filter((r: any) => r.kind === 'song')]
  if (!songs.length) return null
  const source = { name: 'Apple Music', url: about.collectionViewUrl }
  const facts: Fact[] = [
    {
      topic: 'tracks', label: 'Listen', source, confidence: 0.96, detail: 'Extracts of about 30 seconds. Keep looking at a song to play it, and look again to stop.',
      value: { shape: 'tracks', tracks: songs.map((s: any) => ({ name: s.trackName, seconds: Math.round(s.trackTimeMillis / 1000), preview: s.previewUrl })) },
    },
    { topic: 'maker', label: 'By', value: { shape: 'text', text: about.artistName }, source, confidence: 0.95 },
  ]
  if (about.primaryGenreName) facts.push({ topic: 'style', label: 'Genre', value: { shape: 'text', text: about.primaryGenreName }, source, confidence: 0.8 })
  return { facts, views: about.artworkUrl100 ? [sleeve(about.artworkUrl100.replace('100x100', '1000x1000'), 'Apple Music', about.collectionViewUrl)] : [] }
}

/** Its extracts stop working after about a quarter of an hour. */
const FRESH = { ttl: 8 * 60_000 }

export async function deezer(identity: Identity): Promise<Found | null> {
  const { title, artist } = workOf(identity)
  const q = artist ? `artist:"${artist}" album:"${title}"` : `album:"${title}"`
  const { data = [] } = await getJson<any>(withParams('https://api.deezer.com/search/album', { q, limit: 15 }))
  const hit: any = pickWork(data as any[], (r) => ({ title: r.title, artist: r.artist?.name ?? '' }), title, artist)
  if (!hit) return null
  const album = await getJson<any>(`https://api.deezer.com/album/${hit.id}`, FRESH)
  const songs = (album.tracks?.data ?? []) as any[]
  if (!songs.length) return null
  const source = { name: 'Deezer', url: album.link }
  const facts: Fact[] = [{
    topic: 'tracks', label: 'Listen', source, confidence: 0.9, detail: 'Extracts of 30 seconds. Keep looking at a song to play it, and look again to stop.',
    value: { shape: 'tracks', tracks: songs.map((s) => ({ name: s.title, seconds: s.duration, preview: s.preview || undefined })) },
  }]
  const genres = (album.genres?.data ?? []).map((g: any) => g.name)
  if (genres.length) facts.push({ topic: 'style', label: 'Genre', value: { shape: 'text', text: genres.join(', ') }, source, confidence: 0.75 })
  return { facts, views: album.cover_xl ? [sleeve(album.cover_xl, 'Deezer', album.link)] : [] }
}

const MB = 'https://musicbrainz.org/ws/2/'
/** One request a second is what MusicBrainz asks of everyone. It is often slow. */
const ask = <T>(path: string, params: Record<string, string | number>) => getJson<T>(withParams(MB + path, { ...params, fmt: 'json' }), { gap: 1100, timeout: 9000 })
const quoted = (s: string) => `"${s.replace(/["\\]/g, ' ')}"`

interface Release { id: string; date?: string; country?: string; media?: { format?: string }[]; 'label-info'?: { label?: { name?: string }; 'catalog-number'?: string }[] }

/** Editions, credits and samples. Each is sent as soon as it is known. */
export async function musicBrainz(identity: Identity, push: (facts: Fact[]) => void) {
  const { title, artist } = workOf(identity)
  const query = `releasegroup:${quoted(title)}${artist ? ` AND artist:${quoted(artist)}` : ''}`
  const { 'release-groups': groups = [] } = await ask<any>('release-group', { query, limit: 10 })
  // An album and its title song share a name. "Single" in the description means the song.
  const wanted = /\b(single|song)\b/i.test(identity.kind) ? 'Single' : 'Album'
  const group: any = pickWork(groups as any[], (g) => ({
    title: g.title, artist: g['artist-credit']?.map((a: any) => a.name).join(' ') ?? '',
    bonus: (g['primary-type'] === wanted ? 0.5 : 0) - (g['secondary-types']?.length ? 0.3 : 0),
  }), title, artist)
  if (!group) return
  const source = { name: 'MusicBrainz', url: `https://musicbrainz.org/release-group/${group.id}` }
  const year = Number(group['first-release-date']?.slice(0, 4))
  if (year) push([{ topic: 'since', label: 'First released', value: { shape: 'quantity', amount: year, unit: 'year' }, source, confidence: 0.97 }])

  const { releases = [], 'release-count': count = releases.length } = await ask<{ releases?: Release[]; 'release-count'?: number }>('release', { 'release-group': group.id, inc: 'labels+media', limit: 100 })
  if (!releases.length) return
  push([editionsFact(releases, count, source)])
  const first = firstOf(releases)
  const full = await ask<any>(`release/${first.id}`, { inc: 'recordings+artist-credits+artist-rels+recording-level-rels+recording-rels' })
  push(creditFacts(full, source))
}

const firstOf = (releases: Release[]) => releases.filter((r) => r.date).sort((a, b) => (a.date! < b.date! ? -1 : 1))[0] ?? releases[0]
const region = new Intl.DisplayNames('en', { type: 'region' })
const place = (code?: string) => (!code || !/^[A-Z]{2}$/.test(code) || code === 'XW' ? '' : code === 'XE' ? 'Europe' : region.of(code) ?? '')

/** What a collector checks first: how many editions there are, and how to recognise the original. */
export function editionsFact(releases: Release[], count: number, source: Fact['source']): Fact {
  const formats = new Map<string, number>()
  for (const r of releases) for (const f of new Set((r.media ?? []).map((m) => (/vinyl/i.test(m.format ?? '') ? 'vinyl' : m.format)))) if (f) formats.set(f, (formats.get(f) ?? 0) + 1)
  const common = [...formats].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f]) => f)
  const first = firstOf(releases)
  const [label] = first['label-info'] ?? []
  const about = [label?.label?.name && `on ${label.label.name}`, place(first.country) && `in ${place(first.country)}`, first.date && `in ${first.date.slice(0, 4)}`].filter(Boolean).join(' ')
  return {
    topic: 'collecting', label: 'Editions', source, confidence: 0.93,
    value: { shape: 'text', text: `${count} known edition${count === 1 ? '' : 's'}${common.length ? `, mostly on ${new Intl.ListFormat('en').format(common)}` : ''}.` },
    detail: about ? `The earliest listed came out ${about}.${label?.['catalog-number'] ? ` Its catalogue number is ${label['catalog-number']}. Compare it with the one on the spine or label.` : ''}` : undefined,
  }
}

const ROLES: Record<string, string> = { producer: 'producer', engineer: 'engineer', mix: 'mixing', mastering: 'mastering', instrument: '', vocal: 'vocals', arranger: 'arranger', programming: 'programming' }

export function creditFacts(release: any, source: Fact['source']): Fact[] {
  const people = new Map<string, { roles: Set<string>; weight: number }>()
  const samples = new Set<string>()
  const own = new Set((release['artist-credit'] ?? []).map((a: any) => a.name))
  const tracks = (release.media ?? []).flatMap((m: any) => m.tracks ?? [])
  const order = Object.keys(ROLES)
  for (const [relations, weight] of [[release.relations ?? [], 5], ...tracks.map((t: any) => [t.recording?.relations ?? [], 1])] as [any[], number][]) {
    for (const r of relations) {
      if (r.type === 'samples material' && r.direction === 'forward' && r.recording) samples.add([r.recording.title, r.recording['artist-credit']?.[0]?.name].filter(Boolean).join(' by '))
      if (!(r.type in ROLES) || !r.artist?.name || own.has(r.artist.name)) continue
      const role = r.type === 'instrument' ? r.attributes?.[0] : ROLES[r.type]
      if (!role) continue
      const who = people.get(r.artist.name) ?? { roles: new Set(), weight: 0 }
      who.roles.add(role)
      // Those who shaped the whole record come before those who played on one song.
      who.weight += weight * (order.indexOf(r.type) < 3 ? 3 : 1)
      people.set(r.artist.name, who)
    }
  }
  const facts: Fact[] = []
  const top = [...people].sort((a, b) => b[1].weight - a[1].weight).slice(0, 6)
  if (top.length) facts.push({ topic: 'credits', label: 'Who made it', source, confidence: 0.94, value: { shape: 'list', items: top.map(([name, { roles }]) => ({ name: `${name} (${[...roles].slice(0, 2).join(' and ')})` })) } })
  if (samples.size) facts.push({ topic: 'samples', label: 'Samples', source, confidence: 0.94, value: { shape: 'list', items: [...samples].slice(0, 6).map((name) => ({ name })) } })
  return facts
}

import type { Peer, View } from '../shared/types.ts'
import { getJson, withParams } from './net.ts'
import { type Emit, reported } from './report.ts'

export interface Found { image: string; credit: string; creditUrl?: string }

const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php'
const COMMONS = 'https://commons.wikimedia.org/w/api.php'

/** Lead pictures for exact article titles, in one request. Leaves out pictures that are not freely licensed. */
async function articlePictures(titles: string[], width = 400): Promise<Map<string, Found>> {
  const out = new Map<string, Found>()
  const unique = [...new Set(titles.map((t) => t.trim()).filter((t) => t && !/[|#<>[\]{}]/.test(t)))].slice(0, 20)
  if (!unique.length) return out
  const res = await getJson<any>(withParams(WIKIPEDIA, {
    action: 'query', format: 'json', redirects: 1, titles: unique.join('|'), prop: 'pageimages|info', inprop: 'url', piprop: 'thumbnail', pithumbsize: width, pilimit: 20,
  }))
  const moved = new Map<string, string>([...(res.query?.normalized ?? []), ...(res.query?.redirects ?? [])].map((m: any) => [m.from, m.to]))
  const pages = new Map<string, any>(Object.values(res.query?.pages ?? {}).map((p: any) => [p.title, p]))
  for (const title of unique) {
    let at = title
    for (let i = 0; i < 3 && moved.has(at); i++) at = moved.get(at)!
    const page = pages.get(at)
    if (page?.thumbnail) out.set(title, { image: page.thumbnail.source, credit: `Wikipedia: ${page.title}`, creditUrl: page.fullurl })
  }
  return out
}

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2)
/** Two names can share "action figure" and be different things, so the first word has to match as well as most others. */
export function mentions(title: string, name: string) {
  const have = new Set(words(title))
  const wanted = words(name)
  return wanted.length > 0 && have.has(wanted[0]) && wanted.filter((w) => have.has(w)).length >= wanted.length * 0.6
}

const ABOUT = { prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName' }
const creditOf = ({ extmetadata: about }: any) => {
  const by = String(about?.Artist?.value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)
  return [by, about?.LicenseShortName?.value].filter(Boolean).join(', ') || 'Wikimedia Commons'
}
const searchFiles = async (name: string, limit: number, width: number) => {
  const res = await getJson<any>(withParams(COMMONS, {
    action: 'query', format: 'json', generator: 'search', gsrnamespace: 6, gsrlimit: limit, gsrsearch: `filetype:bitmap ${name}`, iiurlwidth: width, ...ABOUT,
  }))
  return Object.values<any>(res.query?.pages ?? {}).sort((a, b) => a.index - b.index).filter((f) => f.imageinfo?.[0]?.thumburl && mentions(f.title, name))
}

async function commons(name: string): Promise<Found | null> {
  const info = (await searchFiles(name, 8, 400))[0]?.imageinfo[0]
  return info ? { image: info.thumburl, credit: creditOf(info), creditUrl: info.descriptionurl } : null
}

/** Has the widest choice, but allows only a few searches a day without an account. */
async function openverse(name: string): Promise<Found | null> {
  const res = await getJson<any>(withParams('https://api.openverse.org/v1/images/', { q: name, page_size: 10 }))
  const hit = res.results?.find((r: any) => mentions(r.title ?? '', name))
  if (!hit) return null
  const licence = `CC ${String(hit.license).toUpperCase()}${hit.license_version ? ` ${hit.license_version}` : ''}`
  return { image: hit.thumbnail ?? hit.url, credit: [hit.creator, licence].filter(Boolean).join(', '), creditUrl: hit.foreign_landing_url }
}

/** One picture per name. Exact titles first because they are the most reliable, then searches, scarcest last. */
export async function picturesFor(peers: Peer[], push: (found: Record<string, Found>) => void, emit: Emit = () => {}, since = performance.now()) {
  let missing = peers.filter((p) => !p.image)
  if (!missing.length) return
  const step = (id: string, name: string, find: () => Promise<Record<string, Found>>) =>
    reported({ id: `near-${id}`, name, gives: 'Pictures of related things' }, emit, since, async () => {
      const found = await find()
      missing = missing.filter((p) => !found[p.name])
      return Object.keys(found).length > 0
    })
  await step('wikipedia', 'Wikipedia', async () => {
    const titles = await articlePictures(missing.flatMap((p) => [p.wikipediaTitle ?? '', p.name]))
    const known: Record<string, Found> = {}
    for (const p of missing) {
      const hit = titles.get(p.wikipediaTitle?.trim() ?? '') ?? titles.get(p.name.trim())
      if (hit) known[p.name] = hit
    }
    if (Object.keys(known).length) push(known)
    return known
  })
  for (const [id, name, search] of [['commons', 'Wikimedia Commons', commons], ['openverse', 'Openverse', openverse]] as const) {
    if (!missing.length) return
    await step(id, name, async () => {
      const found: Record<string, Found> = {}
      await Promise.all(missing.map(async (p) => {
        const hit = await search(p.name).catch(() => null)
        if (hit) push({ [p.name]: (found[p.name] = hit) })
      }))
      return found
    })
  }
}

/** Pictures about the thing that do not show the thing. */
const NOT_IT = /\b(map|range|distribution|logo|icon|diagram|chart|graph|skeletons?|skulls?|illustrati(?:on|e)s?|anatomy|signature|flag|locator|patent|cross.?section|scheme|x-?ray|animation|footprints?|tracks)\b/i
const tidy = (s: string) => s.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()
const readable = (file: string) => tidy(file.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '))
/** Camera numbers and upload codes are not worth reading. */
const spoken = (s: string) => (/\d{5,}|^(img|image|photo|untitled|dsc|dscn)\b|https?:/i.test(s) ? undefined : s.length > 90 ? `${s.slice(0, 88).replace(/\s+\S*$/, '')}…` : s)

const MOST = 6
/** With this many from the article there is no need to search. */
const ENOUGH = 3

/**
 * Other pictures of the same thing. An encyclopedia article shows its variants with a caption
 * saying what each one is, so those come first and a search fills what is left.
 */
export async function viewsOf(name: string, article: string | null): Promise<View[]> {
  const captions = new Map<string, string>()
  if (article) {
    const list = await getJson<any>(`https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(article.replace(/ /g, '_'))}`).catch(() => null)
    for (const item of list?.items ?? []) {
      const caption = tidy(item.caption?.text ?? '')
      if (item.type === 'image' && /\.(jpe?g|png|webp)$/i.test(item.title) && !NOT_IT.test(`${readable(item.title)} ${caption}`)) captions.set(item.title.replace(/_/g, ' '), caption)
    }
  }
  const files: any[] = []
  const titles = [...captions.keys()].slice(0, 14)
  if (titles.length) {
    const res = await getJson<any>(withParams(WIKIPEDIA, { action: 'query', format: 'json', titles: titles.join('|'), iiurlwidth: 960, ...ABOUT })).catch(() => null)
    const pages = new Map(Object.values<any>(res?.query?.pages ?? {}).map((p) => [p.title, p]))
    files.push(...titles.flatMap((t) => pages.get(t) ?? []))
  }
  // A name such as "Coffee f3327912" is a filing number.
  const good = (f: any) => f.imageinfo?.[0]?.thumburl && f.imageinfo[0].width >= 500 && f.imageinfo[0].height >= 300 && !NOT_IT.test(readable(f.title))
  if (files.filter(good).length < ENOUGH) files.push(...await searchFiles(name, 16, 960).catch(() => []))
  const views = new Map<string, View>()
  for (const f of files.filter(good)) {
    const info = f.imageinfo[0]
    const caption = captions.get(f.title) || readable(f.title)
    if (!views.has(f.title)) views.set(f.title, { src: info.thumburl, credit: creditOf(info), href: info.descriptionurl, caption: spoken(caption), exact: mentions(`${readable(f.title)} ${caption}`, name) })
  }
  // One that neither names it nor says what it shows is a guess. The article's first picture is chosen by its editors.
  const [lead] = views.keys()
  for (const [title, v] of views) if (!v.exact && !v.caption && title !== lead) views.delete(title)
  // The ones that name it come first, in the order the article gave them.
  return [...views.values()].sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, MOST)
}

import type { Figure, Identity } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'

/** Collections of solid shapes, under licences that allow this use. */
const SETS: Record<string, string> = {
  'game-icons': 'Game-icons.net, CC BY 3.0', mdi: 'Material Design Icons, Apache 2.0', 'fa6-solid': 'Font Awesome, CC BY 4.0', temaki: 'Temaki, CC0',
  maki: 'Maki, CC0', ph: 'Phosphor, MIT', 'material-symbols': 'Material Symbols, Apache 2.0', tabler: 'Tabler, MIT', healthicons: 'Health Icons, MIT',
}
const ORDER = Object.keys(SETS)
/** Drawn with lines, so there is no shape to fill. */
const HOLLOW = /\b(outline|outlined|light|thin|bold|duotone|off)\b/
/** Words that say how it is drawn and not what it is. */
const STYLE = new Set(['fill', 'filled', 'sharp', 'rounded', 'round', 'solid', 'side'])
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 -]/g, '').split(/[\s-]+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w))

/** An icon called "car-wash" is not a car: every word has to be one that was asked for. */
export function pickIcon(icons: string[], query: string, lying = false): string | null {
  const wanted = words(query)
  const fits = icons.flatMap((icon) => {
    const [set, name] = icon.split(':')
    if (!SETS[set] || HOLLOW.test(name.replace(/-/g, ' '))) return []
    // These two draw the plain name with lines, and the solid one separately.
    if ((set === 'ph' && !/-fill$/.test(name)) || (set === 'tabler' && !/-filled$/.test(name))) return []
    const all = words(name)
    const own = all.filter((w) => !STYLE.has(w))
    if (!own.length || own.some((w) => !wanted.includes(w)) || !own.includes(wanted.at(-1)!)) return []
    // Something measured by its length is seen from the side.
    return [{ icon, score: own.length * 10 + (all.includes('side') ? (lying ? 5 : -5) : 0) - ORDER.indexOf(set) / 10 }]
  })
  return fits.sort((a, b) => b.score - a.score)[0]?.icon ?? null
}

/** Only plain path data is let through, because this ends up in the page. */
export function pathsIn(svg: string): Pick<Figure, 'paths' | 'transform'> | null {
  if (/stroke="(?!none)/.test(svg)) return null
  const paths = [...svg.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, ' ').trim())
  if (!paths.length || paths.some((d) => !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- ]+$/.test(d)) || paths.join('').length > 60_000) return null
  const transform = /<g\b[^>]*?\stransform="([a-z0-9.,()\- ]+)"/.exec(svg)?.[1]
  return { paths, transform }
}

/** "Sports car" is looked for as itself first, and then as a car. */
const queriesFor = ({ name, kind }: Identity) => [...new Set([name, kind, kind.split(' ').at(-1) ?? '', name.split(' ').at(-1) ?? ''].map((q) => q.trim().toLowerCase()).filter((q) => /[a-z]{3}/.test(q)))]

export async function iconFigure(identity: Identity): Promise<Figure | null> {
  for (const query of queriesFor(identity)) {
    const { icons = [] } = await getJson<{ icons?: string[] }>(withParams('https://api.iconify.design/search', { query, limit: 96, prefixes: ORDER.join(',') }))
    const icon = pickIcon(icons, query, identity.lying)
    if (!icon) continue
    const [set, name] = icon.split(':')
    const found = await getJson<any>(withParams(`https://api.iconify.design/${set}.json`, { icons: name }))
    const parent = found.aliases?.[name]?.parent ?? name
    const shape = pathsIn(found.icons?.[parent]?.body ?? '')
    if (shape) return { ...shape, credit: SETS[set], href: `https://icon-sets.iconify.design/${set}/${name}/` }
  }
  return null
}

/** Silhouettes of living and extinct species, drawn by biologists and artists. */
export async function speciesFigure(scientificName: string): Promise<Figure | null> {
  const { build } = await getJson<{ build: number }>('https://api.phylopic.org/')
  const found = await getJson<any>(withParams('https://api.phylopic.org/nodes', { build, filter_name: scientificName.toLowerCase(), page: 0, embed_items: 'true', embed_primaryImage: 'true' }))
  const image = found._embedded?.items?.[0]?._embedded?.primaryImage
  const at = image?._links?.vectorFile?.href
  if (!at || !at.startsWith('https://images.phylopic.org/')) return null
  const res = await fetch(at, { signal: AbortSignal.timeout(7000) })
  const shape = res.ok ? pathsIn(await res.text()) : null
  return shape && { ...shape, credit: `${image.attribution || 'PhyloPic'}, via PhyloPic`, href: `https://www.phylopic.org${image._links.self?.href?.split('?')[0] ?? ''}` }
}

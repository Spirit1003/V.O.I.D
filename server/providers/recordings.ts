import type { Fact, Recording } from '../../shared/types.ts'
import { getJson, withParams } from '../net.ts'

const COMMONS = 'https://commons.wikimedia.org/w/api.php'
/** Wide enough to see, small enough to start at once. */
const WIDE = 720

/** A film or a recording Wikidata names for exactly this thing. Every file on Commons is free to use with credit. */
export async function commonsRecording(kind: 'film' | 'sounds', file: string): Promise<Fact[]> {
  const res = await getJson<any>(withParams(COMMONS, {
    action: 'query', format: 'json', titles: `File:${file}`, prop: 'videoinfo', viprop: 'derivatives|url|extmetadata|mime|size', viurlwidth: 640, viextmetadatafilter: 'Artist|LicenseShortName',
  }))
  const info = Object.values<any>(res.query?.pages ?? {})[0]?.videoinfo?.[0]
  if (!info?.url) return []
  const by = String(info.extmetadata?.Artist?.value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)
  const credit = [by, info.extmetadata?.LicenseShortName?.value].filter(Boolean).join(', ') || 'Wikimedia Commons'
  const source = { name: 'Wikimedia Commons', url: info.descriptionurl }
  const versions = (info.derivatives ?? []).filter((d: any) => d.src)
  if (kind === 'sounds') {
    // Browsers all play MP3, and not all play Ogg.
    const src = versions.find((d: any) => /mpeg|mp3/.test(d.type ?? ''))?.src ?? info.url
    return [{ topic: 'sounds', label: 'Hear it', value: { shape: 'recordings', sounds: [{ name: 'Recording', src, preview: src, credit, href: info.descriptionurl }] }, source, confidence: 0.93 }]
  }
  const small = versions.filter((d: any) => /^video\/(webm|mp4)/.test(d.type ?? '') && d.width <= WIDE).sort((a: any, b: any) => b.width - a.width)[0]
  // Commons also offers QuickTime, which browsers do not play. Without a small version it can be a file of a gigabyte.
  if (!small) return []
  return [{
    topic: 'film', label: 'On film', source, confidence: 0.93,
    value: { shape: 'video', src: small.src, poster: info.thumburl, seconds: Math.round(info.duration ?? 0) || undefined, credit, href: info.descriptionurl },
  }]
}

/** Some places are given as a country code, which nobody wants to read. */
const placeName = (place: string) => (/^[A-Z]{2}$/.test(place) ? COUNTRIES.of(place) ?? place : place)
const COUNTRIES = new Intl.DisplayNames(['en'], { type: 'region' })

/** What an animal sounds like, from observations others have confirmed and allowed to be shared. */
export async function animalSounds(taxonId: number, source: Fact['source']): Promise<Fact[]> {
  const res = await getJson<any>(withParams('https://api.inaturalist.org/v1/observations', {
    taxon_id: taxonId, sounds: 'true', quality_grade: 'research', sound_license: 'cc0,cc-by,cc-by-sa,cc-by-nc,cc-by-nc-sa', order_by: 'votes', per_page: 6,
  }))
  const sounds = (res.results ?? []).flatMap((o: any): Recording[] => {
    const s = o.sounds?.find((x: any) => x.license_code && x.file_url && !x.hidden)
    if (!s) return []
    const where = String(o.place_guess ?? '').split(',').at(-1)?.trim()
    return [{ name: [where && !/\d/.test(where) ? placeName(where) : 'Recording', o.observed_on?.slice(0, 4)].filter(Boolean).join(', '), src: s.file_url, preview: s.file_url, credit: s.attribution, href: `https://www.inaturalist.org/observations/${o.id}` }]
  })
  const unique = sounds.filter((s: Recording, i: number) => sounds.findIndex((x: Recording) => x.name === s.name) === i).slice(0, 3)
  return unique.length ? [{ topic: 'sounds', label: 'Hear it', value: { shape: 'recordings', sounds: unique }, detail: 'Recorded by people who heard one. Keep looking to play it.', source, confidence: 0.92 }] : []
}

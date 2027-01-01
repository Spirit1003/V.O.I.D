import { describe, expect, it } from 'vitest'
import { creditFacts, editionsFact, pickWork, workOf } from '../server/providers/music.ts'
import { RATE, tempoOf } from '../src/music/analyse.ts'

const read = (r: { t: string; a: string }) => ({ title: r.t, artist: r.a })
const mb = { name: 'MusicBrainz' }

describe('finding the right record', () => {
  const shop = [
    { t: 'Thriller 40', a: 'Michael Jackson' }, { t: 'Thriller (25th Anniversary) [Deluxe Edition]', a: 'Michael Jackson' },
    { t: 'Thriller', a: 'Michael Jackson' }, { t: 'Thriller', a: 'Fall Out Boy' }, { t: 'Thriller: Live in Tokyo', a: 'Michael Jackson' },
  ]
  it('prefers the plain edition by the right artist', () => {
    expect(pickWork(shop, read, 'Thriller', 'Michael Jackson')).toBe(shop[2])
  })
  it('accepts a remaster when that is all there is', () => {
    const only = [{ t: 'The Dark Side of the Moon (50th Anniversary) [Remastered]', a: 'Pink Floyd' }]
    expect(pickWork(only, read, 'The Dark Side of the Moon', 'Pink Floyd')).toBe(only[0])
  })
  it('returns nothing rather than a cover version or somebody else', () => {
    expect(pickWork([{ t: 'Dub Side of the Moon', a: 'Easy Star All-Stars' }], read, 'The Dark Side of the Moon', 'Pink Floyd')).toBeNull()
    expect(pickWork([{ t: 'Rumours - A Tribute to Fleetwood Mac', a: 'Various' }], read, 'Rumours')).toBeNull()
  })
  it('ignores accents, and copes with titles written in another script', () => {
    expect(pickWork([{ t: 'Racine carrée', a: 'Stromae' }], read, 'Racine carree', 'Stromae')).not.toBeNull()
    expect(pickWork([{ t: '무대', a: 'A' }], read, '무대', 'A')).not.toBeNull()
  })
  it('reads the artist out of a neighbour, and drops what an encyclopedia adds', () => {
    expect(workOf({ name: 'Rumours by Fleetwood Mac' })).toEqual({ title: 'Rumours', artist: 'Fleetwood Mac' })
    expect(workOf({ name: 'Thriller (Michael Jackson album)', brand: 'Michael Jackson' })).toEqual({ title: 'Thriller', artist: 'Michael Jackson' })
    expect(workOf({ name: 'Stand by Me', brand: 'Ben E. King' }).artist).toBe('Ben E. King')
  })
})

describe('MusicBrainz', () => {
  it('tells how to recognise the first edition', () => {
    const release = (id: string, date: string, country: string, format: string) => ({ id, date, country, media: [{ format }], 'label-info': [{ label: { name: 'Harvest' }, 'catalog-number': `SHVL ${id}` }] })
    const fact = editionsFact([release('2', '1984', 'JP', 'CD'), release('804', '1973-03-16', 'GB', '12" Vinyl'), release('3', '1990', 'US', '7" Vinyl')], 214, mb)
    expect(fact.value).toEqual({ shape: 'text', text: '214 known editions, mostly on vinyl and CD.' })
    expect(fact.detail).toMatch(/on Harvest in United Kingdom in 1973\. Its catalogue number is SHVL 804/)
  })
  it('puts those who shaped the record first, and lists what it samples', () => {
    const facts = creditFacts({
      'artist-credit': [{ name: 'The Band' }],
      relations: [{ type: 'producer', artist: { name: 'Ada' } }],
      media: [{ tracks: [1, 2, 3].map(() => ({ recording: { relations: [
        { type: 'instrument', attributes: ['bass'], artist: { name: 'Bo' } }, { type: 'vocal', artist: { name: 'The Band' } },
        { type: 'samples material', direction: 'forward', recording: { title: 'Old Song', 'artist-credit': [{ name: 'Cy' }] } },
      ] } })) }],
    }, mb)
    expect(facts[0].value).toEqual({ shape: 'list', items: [{ name: 'Ada (producer)' }, { name: 'Bo (bass)' }] })
    expect(facts[1].value).toEqual({ shape: 'list', items: [{ name: 'Old Song by Cy' }] })
  })
})

describe('tempo', () => {
  const clicks = (bpm: number, seconds = 20) => {
    const out = new Float32Array(RATE * seconds)
    for (let t = 0; t < seconds; t += 60 / bpm) for (let i = 0; i < 900; i++) out[Math.round(t * RATE) + i] = Math.sin(i * 0.9) * Math.exp(-i / 180)
    return out.subarray(0, RATE * seconds)
  }
  it.each([84, 100, 117, 128, 150])('hears %i beats a minute', (bpm) => {
    expect(Math.abs(tempoOf(clicks(bpm))! - bpm)).toBeLessThanOrEqual(1)
  })
  it('gives no number when there is no beat', () => {
    expect(tempoOf(new Float32Array(RATE * 10))).toBeNull()
    expect(tempoOf(Float32Array.from({ length: RATE * 10 }, (_, i) => Math.sin(i * 0.05)))).toBeNull()
  })
})

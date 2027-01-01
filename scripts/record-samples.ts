/**
 * Builds public/sandbox/*.json, the frozen datasets of the sandbox. Name some to rebuild only those.
 * Estimates are written by hand below, standing in for the vision model. Everything with a source is fetched when this runs.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { getJson, withParams } from '../server/net.ts'
import { picturesFor } from '../server/pictures.ts'
import { retrieve } from '../server/retrieve.ts'
import type { Fact, Figure, Identity, Part, View } from '../shared/types.ts'
import type { Dataset } from '../src/sandbox/samples.ts'
import { guess, keep, list, peers, PRICE, risk, steps, text } from './write-facts.ts'

interface Sample { id: string; label: string; file?: string; /** Its maker, when the file page does not say. */ by?: string; crop?: Dataset['crop']; identity: Identity; facts: Fact[]; /** Nothing is asked: there is no database for it. */ alone?: boolean }
const who = (name: string, category: Identity['category'], kind: string, more: Partial<Identity> = {}): Identity => ({ name, category, kind, confidence: 0.95, couldAlsoBe: [], wikipediaTitle: name, searchQuery: name, ...more })
const parts = (...all: [string, string, number, number][]) => guess('parts', { shape: 'parts', parts: all.map(([name, role, x, y]): Part => ({ name, role, x, y })) }, 0.85)

const SAMPLE_FACTS: Sample[] = [
  {
    id: 'album', label: 'Kind of Blue', identity: who('Kind of Blue', 'music', 'jazz album', { brand: 'Miles Davis' }),
    facts: [
      guess('history', text('Recorded in two sessions in New York in the spring of 1959.'), 0.93),
      guess('surprise', text('Nearly every piece on it is the first complete take.'), 0.85),
      guess('culture', text('Often called the best-selling jazz album of all time.'), 0.85),
      guess('sound', text('Trumpet, two saxophones, piano, bass and drums'), 0.93),
      guess('technique', text('The players got only sketches of scales, shortly before recording.'), 0.85),
      guess('remake', steps('Hold a D minor chord.', 'Improvise on the white keys, starting from D.', 'Leave long silences between phrases.'), 0.85),
      guess('influences', text('Made modal jazz widely known'), 0.85),
      guess('authenticity', text('The first American label says CL 1355 or CS 8163.'), 0.85),
      guess('condition', text('Look for scratches under a lamp, and split seams on the sleeve.'), 0.85),
      guess('demand', text('Clean first pressings are sought after'), 0.75),
      guess('simple', text('Calm music in which each player tells a story.'), 0.9),
      guess('analogy', text('Like a conversation in which nobody interrupts.'), 0.8),
      guess('myth', text('Bill Evans is not the only pianist. Wynton Kelly plays one track.'), 0.93),
      guess('question', text('Why does it sound so unhurried?'), 0.85, 'The chords change rarely, so the players have time.'),
      peers([['A Love Supreme by John Coltrane', 'More intense', null, 'A Love Supreme'], ['Time Out by The Dave Brubeck Quartet', 'Unusual rhythms', null, 'Time Out (album)'], ['Mingus Ah Um by Charles Mingus', 'Louder, rooted in gospel', null, 'Mingus Ah Um']]),
    ],
  },
  {
    id: 'animal', label: 'Wolf', file: 'File:Eurasian wolf 2.jpg', identity: who('Wolf', 'animal', 'wild canid', { scientificName: 'Canis lupus', couldAlsoBe: ['Dog'] }),
    facts: [
      guess('danger', risk(2), 0.85, 'Attacks on people are rare. Keep your distance, do not run, and never feed one.'),
      guess('diet', list('Deer', 'Elk', 'Wild boar', 'Hares', 'Carrion'), 0.92),
      guess('behaviour', text('Lives in family groups and tires out large prey together.'), 0.92),
      guess('history', text('The first animal people tamed. All dogs descend from wolves.'), 0.92),
      guess('surprise', text('A howl can be heard several kilometres away.'), 0.88),
      guess('culture', text('In legend, a she-wolf raised the twins who founded Rome.'), 0.93),
      guess('encounter', text('Stand tall, face it and back away slowly.'), 0.88),
      guess('form', text('Long legs, narrow chest, hanging tail'), 0.88),
      guess('style', text('Heavy ruff, pale muzzle'), 0.7),
      guess('remake', steps('Draw a wedge for the head.', 'Add a wider shape for the ruff.', 'Keep the legs long and close together.'), 0.8),
      guess('specs', text('42 teeth'), 0.88),
      guess('weight', { shape: 'range', low: 25, high: 50, unit: 'kg' }, 0.8),
      guess('speed', { shape: 'quantity', amount: 60, unit: 'km/h' }, 0.7),
      guess('lifespan', { shape: 'range', low: 6, high: 8, unit: 'years' }, 0.75),
      guess('size', { shape: 'size', metres: 0.75, axis: 'height' }, 0.75),
      guess('rules', text('Protected in many countries'), 0.85),
      guess('authenticity', text('Yellow eyes, longer legs than a dog, and a straight tail.'), 0.8),
      guess('simple', text('The wild ancestor of every dog, living and hunting with its family.'), 0.95),
      guess('analogy', text('More like a family than a gang'), 0.88),
      guess('myth', text('A pack is not led by a fighter, but by two parents.'), 0.92),
      guess('question', text('Why do wolves howl?'), 0.88, 'To find each other, and to tell other packs to stay away. Not at the moon.'),
      peers([['Coyote', 'Smaller, sharper face', null, 'Coyote'], ['Golden jackal', 'Fox-sized', null, 'Golden jackal'], ['African wild dog', 'Patchy coat', null, 'African wild dog'], ['Maned wolf', 'Not a wolf at all', null, 'Maned wolf']]),
    ],
  },
  {
    id: 'perfume', label: 'Chanel No. 5', file: 'File:CHANEL No5 parfum.jpg', identity: who('Chanel No. 5', 'product', 'eau de parfum', { brand: 'Chanel', aisle: 'beauty' }),
    facts: [
      guess('hazard', risk(2), 0.88, 'Burns easily. Keep it away from flames and eyes. Fragrances can irritate sensitive skin.'),
      guess('materials', list('Aldehydes', 'Ylang-ylang', 'Jasmine', 'Rose', 'Sandalwood', 'Vanilla'), 0.82, 'What people smell in it, from the first minute to the last hours.'),
      guess('history', text('In 1921, Coco Chanel chose the fifth of several numbered samples.'), 0.93),
      guess('surprise', text('Andy Warhol turned the bottle into prints in 1985.'), 0.88),
      guess('culture', text('Marilyn Monroe said it was all she wore in bed.'), 0.88),
      guess('how', text('First a sparkle, then flowers, then woods and vanilla.'), 0.88),
      guess('form', text('Plain rectangle, white label, gem-cut stopper'), 0.92),
      guess('style', text('Modernist laboratory bottle'), 0.85),
      guess('influences', text('Opened the way for perfumes that smell of an idea.'), 0.82),
      guess('care', text('Keep it cool and dark. Light and heat spoil it first.'), 0.92),
      guess('price', { shape: 'range', low: 100, high: 180, unit: 'USD' }, 0.5, 'For 50 to 100 ml of eau de parfum in a shop.'),
      guess('authenticity', text('The batch codes on the bottle and the box should match.'), 0.82),
      guess('collecting', text('Common, except sealed bottles from before 1960'), 0.65),
      guess('simple', text('A smell of flowers and something like clean soap.'), 0.88),
      guess('analogy', text('An orchestra instead of a solo.'), 0.8),
      guess('myth', text('Not the first perfume with aldehydes, but it made them famous.'), 0.85),
      peers([['Shalimar', 'Warm, with vanilla', null, 'Shalimar (perfume)'], ['Arpège', 'Another floral with aldehydes', null, 'Arpège'], ['Joy', 'Rose and jasmine', null, 'Joy (perfume)']]),
    ],
  },
  {
    id: 'camera', label: 'Leica M3', file: 'File:Leica M3 mg 3848.jpg', crop: { x: 0, y: 0, w: 1, h: 0.565 }, identity: who('Leica M3', 'object', 'rangefinder camera', { brand: 'Leica', couldAlsoBe: ['Leica M2'] }),
    facts: [
      parts(['Speed dial', 'Sets how long the shutter stays open', 0.385, 0.24], ['Viewfinder', 'Shows the frame for the lens in use', 0.752, 0.345], ['Rangefinder window', 'Sees from a second angle to measure distance', 0.377, 0.365], ['Lens', 'Locks into the mount with a short turn', 0.589, 0.79], ['Self-timer', 'Waits before the shutter opens', 0.302, 0.67], ['Frame selector', 'Previews the frame of another lens', 0.726, 0.63]),
      guess('how', steps('Two windows see the same thing.', 'Turning the lens moves one picture.', 'When both line up, it is in focus.'), 0.92),
      guess('specs', text('35 mm film, up to 1/1000 s'), 0.92),
      guess('fits', text('Leica M lenses, older ones with an adapter'), 0.92),
      guess('limits', text('No light meter inside'), 0.92),
      guess('care', text('Fire the shutter now and then. The slow speeds stick with age.'), 0.85),
      guess('hazard', risk(0), 0.9),
      guess('size', { shape: 'size', metres: 0.138, axis: 'length', across: 0.077 }, 0.85),
      guess('history', text('Its lens mount from 1954 is still in use.'), 0.92),
      guess('culture', text('A favourite of reporters, because it is quiet and quick.'), 0.85),
      guess('price', { shape: 'range', low: 900, high: 2000, unit: 'USD' }, 0.5, 'Used, for a working body without a lens. Condition decides.'),
      guess('authenticity', text('The number on top should start at 700000 or above.'), 0.85),
      guess('condition', text('Check the shutter at slow speeds, and for a clear viewfinder.'), 0.9),
      guess('collecting', text('Not rare. Early and black-painted ones are.'), 0.85),
      guess('demand', text('Steady, because people still use them'), 0.8),
      guess('form', text('Rounded ends, flat top, three windows'), 0.9),
      guess('technique', text('Machined brass covers on a cast body, wrapped in textured vulcanite.'), 0.75),
      guess('simple', text('A camera that focuses by lining up two pictures.'), 0.95),
      guess('analogy', text('It judges distance the way two eyes do.'), 0.92),
      guess('myth', text('You do not look through the lens, but through a separate window.'), 0.95),
      peers([['Leica M2', 'Wider frames, simpler counter', 1200, 'Leica M2'], ['Nikon SP', 'Its rival from Japan', 2500, 'Nikon SP'], ['Canon 7', 'Cheaper, with a light meter', 350, 'Canon 7'], ['Voigtländer Bessa', 'Newer, takes the same lenses', 700, 'Voigtländer']], PRICE),
    ],
  },
  {
    id: 'chemical', label: 'Aspirin', file: 'File:Box of aspirin tablets, London, England, 1949-1966 Wellcome L0058543.jpg', by: 'Wellcome Collection', identity: who('Aspirin', 'object', 'medicine, acetylsalicylic acid'),
    facts: [
      guess('hazard', risk(2), 0.85, 'An overdose is dangerous. It thins the blood and can irritate the stomach.'),
      guess('limits', text('Not for children or teenagers with a virus'), 0.93),
      guess('how', text('It stops the body making messengers of pain, fever and swelling.'), 0.93),
      guess('specs', text('300 to 500 mg in a usual tablet'), 0.88),
      guess('history', text('Felix Hoffmann made it in pure form at Bayer in 1897.'), 0.92),
      guess('surprise', text('Willow bark, an ancient remedy, contains a close relative of it.'), 0.93),
      guess('technique', text('Salicylic acid reacts with acetic anhydride, then crystallises as it cools.'), 0.9),
      guess('care', text('Keep it dry. A smell of vinegar means it is breaking down.'), 0.92),
      guess('simple', text('A medicine that turns down signals for pain and fever.'), 0.93),
      guess('analogy', text('It turns down the alarm, not the fire'), 0.8),
      guess('myth', text('It is not willow bark in a pill, but a changed molecule.'), 0.85),
      guess('question', text('Why do some people take a little daily?'), 0.88, 'On a doctor’s advice, because it keeps blood from clotting.'),
      peers([['Ibuprofen', 'Similar, shorter effect on blood', null, 'Ibuprofen'], ['Paracetamol', 'Against pain and fever, not swelling', null, 'Paracetamol'], ['Naproxen', 'Works for longer', null, 'Naproxen']]),
    ],
  },
  {
    id: 'building', label: 'Eiffel Tower', file: 'File:Tour Eiffel Wikimedia Commons (cropped).jpg', identity: who('Eiffel Tower', 'object', 'iron lattice tower'),
    facts: [
      guess('history', text('Built for the World’s Fair of 1889, to stand 20 years.'), 0.93),
      guess('surprise', text('It is up to 15 cm taller in summer.'), 0.92),
      guess('culture', text('Artists protested against it in 1887. Now it stands for Paris.'), 0.92),
      guess('how', text('Its curved legs carry the wind straight into the ground.'), 0.9),
      guess('specs', text('18,000 parts, 2.5 million rivets'), 0.92),
      guess('care', text('Repainted by hand about every seven years, against rust.'), 0.9),
      guess('technique', text('Every part was drawn and drilled in a workshop, then riveted together.'), 0.92),
      guess('form', text('Four legs that curve into one spire'), 0.92),
      guess('simple', text('A very tall iron frame that the wind blows through.'), 0.92),
      guess('analogy', text('Melted over its base, only 6 cm thick'), 0.8),
      guess('myth', text('Gustave Eiffel did not draw it first. Two of his engineers did.'), 0.92),
      guess('encounter', text('Book the lift ahead, or take the stairs to the second floor.'), 0.88),
      peers([['Tokyo Tower', 'Modelled on it', 333, 'Tokyo Tower'], ['Blackpool Tower', 'Inspired by it in 1894', 158, 'Blackpool Tower'], ['CN Tower', 'Concrete', 553, 'CN Tower'], ['Statue of Liberty', 'Has a frame by Eiffel', 93, 'Statue of Liberty']], { topic: 'size', label: 'height', unit: 'm', better: 'high' }, 330),
    ],
  },
  {
    id: 'antique', label: 'Penny Black', file: 'File:Penny black.jpg', identity: who('Penny Black', 'object', 'postage stamp', { couldAlsoBe: ['Penny Red'] }),
    facts: [
      guess('size', { shape: 'size', metres: 0.022, axis: 'height', across: 0.019 }, 0.8),
      guess('history', text('The first stamp of a public postal system, from May 1840.'), 0.95),
      guess('surprise', text('It is not rare: over a million of 68 million still exist.'), 0.9),
      guess('culture', text('British stamps still carry no country name, because Britain had them first.'), 0.93),
      guess('technique', text('Engraved in steel, printed in sheets of 240, and cut by hand.'), 0.92),
      guess('materials', list('Watermarked paper', 'Black ink', 'Gum'), 0.85),
      guess('authenticity', text('Hold it to the light to see a small crown.'), 0.9),
      guess('condition', text('Four clear margins count most, then a light cancel.'), 0.93),
      guess('price', { shape: 'range', low: 50, high: 400, unit: 'USD' }, 0.5, 'Used. Unused ones with gum cost thousands.'),
      guess('demand', text('Always wanted'), 0.82),
      guess('collecting', text('Plate 11 is the scarcest'), 0.88),
      guess('care', text('Use tweezers, never fingers, and keep it out of the light.'), 0.93),
      guess('style', text('Engraved portrait of young Victoria'), 0.88),
      guess('influences', text('Within a few years, countries around the world copied the idea.'), 0.88),
      guess('simple', text('The first sticker that proved you had paid for a letter.'), 0.95),
      guess('myth', text('Old does not mean priceless. Damaged ones are cheap.'), 0.8),
      peers([['Penny Red', 'Its successor, easier to cancel', 5, 'Penny Red'], ['Two penny blue', 'Issued days later, for heavier letters', 200, 'Two penny blue'], ['Basel Dove', 'The first in several colours', 9000, 'Basel Dove']], PRICE),
    ],
  },
  {
    id: 'unknown', label: 'Handmade vase', file: 'File:Ian Sprague spheroidal stoneware vase St Kilda 1-12-2015.jpg', alone: true,
    identity: { ...who('Handmade stoneware vase', 'object', 'one of a kind'), confidence: 0.72, wikipediaTitle: undefined },
    facts: [
      { topic: 'maker', label: 'Made by', value: text('Ian Sprague'), source: { name: 'Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:Ian_Sprague_spheroidal_stoneware_vase_St_Kilda_1-12-2015.jpg' }, confidence: 0.85 },
      guess('materials', list('Coarse stoneware clay', 'Iron-rich slip', 'Ash glaze'), 0.65),
      guess('size', { shape: 'size', metres: 0.25, axis: 'height', across: 0.26 }, 0.4),
      guess('technique', text('Built by hand, then scored with a tool through the wet clay.'), 0.65),
      guess('form', text('Round and heavy, with a small mouth'), 0.85),
    ],
  },
]

const day = new Date().toISOString().slice(0, 10)
const COMMONS = 'https://commons.wikimedia.org/w/api.php'
const wanted = process.argv.slice(2)
const chosen = SAMPLE_FACTS.filter((s) => !wanted.length || wanted.includes(s.id))
await mkdir('public/sandbox/img', { recursive: true })

// One request finds every photograph and its maker.
const files = new Map<string, any>()
const about = await getJson<any>(withParams(COMMONS, { action: 'query', format: 'json', titles: SAMPLE_FACTS.flatMap((s) => s.file ?? []).join('|'), prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 960, iiextmetadatafilter: 'Artist|LicenseShortName' }))
for (const page of Object.values<any>(about.query.pages)) if (page.imageinfo) files.set(page.title, page.imageinfo[0])

// One sample after another: Wikimedia slows down whoever asks everything at once.
for (const { id, label, file, by: maker, crop, identity, facts, alone } of chosen) {
  const live: Fact[] = []
  const views: View[] = []
  let figure: Figure | null = null
  const troubled: string[] = []
  if (!alone) {
    await retrieve(identity, (e) => {
      if (e.t === 'facts') live.push(...e.facts)
      if (e.t === 'views') views.push(...e.views)
      if (e.t === 'figure') figure = e.figure
      if (e.t === 'source' && (e.state === 'failed' || e.state === 'partial')) troubled.push(`${e.name}: ${e.detail}`)
    }, undefined, true)
  }
  await Promise.all(facts.map(async ({ value }) => {
    if (value.shape !== 'peers') return
    await picturesFor(value.peers, (found) => value.peers.forEach((p) => Object.assign(p, found[p.name])))
    // Covers are under copyright, so only pictures from Commons are copied.
    await Promise.all(value.peers.map(async (p, i) => { if (p.image?.includes('/wikipedia/commons/')) p.image = await keep(p.image, 'sandbox', `${id}-near-${i}`) }))
  }))
  await Promise.all(live.map(async ({ value }) => {
    if (value.shape === 'video' && value.poster) value.poster = await keep(value.poster, 'sandbox', `${id}-film`)
    if (value.shape === 'places') value.tiles = (await Promise.all(value.tiles.map((t, i) => keep(t, 'sandbox', `${id}-range-${i}`)))) as [string, string]
  }))
  const info = file && files.get(file)
  const by = info && [maker || String(info.extmetadata?.Artist?.value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 60), info.extmetadata?.LicenseShortName?.value].filter(Boolean).join(', ')
  const sleeve = views.find((v) => v.whole)
  const dataset: Dataset = {
    id, label, origin: 'recorded', made: day, identity, facts: [...facts, ...live], views: views.slice(0, 5), figure, crop, whole: !info && !!sleeve || undefined,
    photo: info ? await keep(info.thumburl, 'sandbox', id) : sleeve?.src,
    credit: info ? `Photo: ${by}${crop ? ' (cropped)' : ''}` : sleeve && `Sleeve: ${sleeve.credit}`, creditUrl: info ? info.descriptionurl : sleeve?.href,
  }
  await writeFile(`public/sandbox/${id}.json`, JSON.stringify(dataset, null, 1))
  console.log(id, '|', live.map((f) => f.topic).join(' '), troubled.length ? `| TROUBLE ${troubled.join('; ')}` : '')
}

// The food sample is the one from the demo, so that both show the same thing.
if (!wanted.length || wanted.includes('food')) {
  const demo = JSON.parse(await readFile('public/demo/nutella.json', 'utf8'))
  const of = (t: string) => demo.events.filter((e: any) => e.t === t)
  const { x, y, w, h } = demo.target
  // Room around the jar, so that its edge can be found.
  const area = { x: x - w * 0.35, y: Math.max(0, y - 0.03), w: w * 1.7, h: h + 0.1 }
  const dataset: Dataset = {
    id: 'food', label: 'Nutella', origin: 'recorded', made: day, identity: of('identity')[0].identity, facts: of('facts').flatMap((e: any) => e.facts),
    views: of('views').flatMap((e: any) => e.views), figure: null, photo: demo.photo, crop: area, credit: demo.credit, creditUrl: demo.creditUrl,
  }
  await writeFile('public/sandbox/food.json', JSON.stringify(dataset, null, 1))
  console.log('food | from the demo')
}

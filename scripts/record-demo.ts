/**
 * Builds public/demo/*.json.
 * The identification is written by hand below, standing in for the vision model.
 * Everything with a source is fetched from the real providers when this runs.
 * Timings are paced for the demo and are not a measurement.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { picturesFor } from '../server/pictures.ts'
import { retrieve } from '../server/retrieve.ts'
import type { Fact, Identity, Part, VoiEvent } from '../shared/types.ts'
import type { DemoScene } from '../src/world/feed.ts'
import { guess, keep as keepIn, list, peers, PRICE, risk, steps, text } from './write-facts.ts'

interface Scene extends Omit<DemoScene, 'events'> { identity: Identity; parts?: Part[]; facts: Fact[] }

const SCENES: Scene[] = [
  {
    id: 'moka', label: 'Moka pot', photo: '/demo/moka.jpg', credit: 'Photo: Alexandre Albore, public domain (sides extended)',
    creditUrl: 'https://commons.wikimedia.org/wiki/File:Macchinetta.jpg', target: { x: 0.342, y: 0.143, w: 0.386, h: 0.73 },
    identity: { name: 'Moka pot', category: 'object', kind: 'stovetop coffee maker', confidence: 0.96, couldAlsoBe: ['Percolator'], wikipediaTitle: 'Moka pot', searchQuery: 'moka pot' },
    parts: [
      { name: 'Lid', role: 'Lifts to show when coffee starts to flow', x: 0.501, y: 0.171 },
      { name: 'Spout', role: 'Pours the finished coffee', x: 0.36, y: 0.268 },
      { name: 'Upper chamber', role: 'Coffee rises up a central column and collects here', x: 0.5, y: 0.35 },
      { name: 'Handle', role: 'Plastic, so it stays cool enough to hold', x: 0.7, y: 0.42 },
      { name: 'Waist', role: 'Screws tight on a gasket. The ground coffee sits inside', x: 0.5, y: 0.54 },
      { name: 'Boiler', role: 'Water heats here until pressure pushes it upward', x: 0.5, y: 0.74 },
    ],
    facts: [
      guess('how', text('Heat builds pressure, which drives water up through the coffee.'), 0.95),
      guess('hazard', risk(2), 0.85, 'Hot water under pressure. Let it cool before unscrewing it, and keep the safety valve clear.'),
      guess('materials', list('Aluminium', 'Plastic', 'Rubber'), 0.85, 'Steel versions exist too, and those work on induction hobs.'),
      guess('care', text('Rinse with water only. A dishwasher dulls and pits the aluminium.'), 0.88),
      guess('size', { shape: 'size', metres: 0.2, axis: 'height' }, 0.6),
      guess('price', { shape: 'range', low: 25, high: 45, unit: 'USD' }, 0.6, 'For a three-cup pot from a known maker.'),
      guess('history', text('Alfonso Bialetti launched it in 1933.'), 0.9),
      guess('surprise', text('In 2016, Renato Bialetti’s ashes were placed in a giant moka pot.'), 0.9),
      guess('culture', text('The everyday coffee of Italian homes, where many families own several sizes.'), 0.85),
      guess('encounter', text('Fill water to just below the valve, and never press the coffee.'), 0.9),
      guess('form', text('Eight flat sides and a narrow waist'), 0.9),
      guess('technique', text('Cast in aluminium, then polished along each flat side.'), 0.8),
      guess('style', text('Italian Art Deco'), 0.85),
      guess('influences', text('Often said to borrow its idea from old washing boilers.'), 0.7),
      guess('remake', steps('Draw two octagons, joined at a narrow waist.', 'Split each half into eight flat panels.', 'Shade neighbouring panels in different greys.'), 0.8),
      guess('specs', text('Brews at 1 to 2 bar'), 0.8),
      guess('limits', text('No induction without an adapter'), 0.9),
      guess('rules', text('Must meet EU food contact rules'), 0.85),
      guess('authenticity', text('A genuine Bialetti shows a little man with a moustache.'), 0.85),
      guess('condition', text('Check the valve and gasket, and look for pitting inside.'), 0.88),
      guess('demand', text('Ordinary used pots sell for little'), 0.7),
      guess('simple', text('Steam pressure pushes hot water up through the coffee.'), 0.95),
      guess('analogy', text('Like a squeezed bottle with a straw'), 0.9),
      guess('myth', text('It does not make true espresso. The pressure is several times lower.'), 0.92),
      guess('question', text('Why does it gurgle at the end?'), 0.9, 'The water has run out, so steam is coming up the tube instead.'),
      peers([['Percolator', 'Cycles the water', 35, 'Coffee percolator'], ['French press', 'Fuller body', 30, 'French press'], ['AeroPress', 'Quick to clean', 40, 'AeroPress'], ['Vacuum coffee maker', 'A show at the table', 70, 'Vacuum coffee maker']], PRICE),
      guess('collecting', text('Common. Early models interest collectors.'), 0.75),
    ],
  },
  {
    id: 'fox', label: 'Red fox', photo: '/demo/fox.jpg', credit: 'Photo: public domain, via Wikimedia Commons',
    creditUrl: 'https://commons.wikimedia.org/wiki/File:Vulpes_vulpes_standing_in_snow.jpg', target: { x: 0.11, y: 0.14, w: 0.8, h: 0.81 },
    identity: { name: 'Red fox', category: 'animal', kind: 'wild canid', confidence: 0.98, couldAlsoBe: ['Grey fox'], scientificName: 'Vulpes vulpes', wikipediaTitle: 'Red fox', searchQuery: 'red fox' },
    facts: [
      guess('danger', risk(1), 0.9, 'Shy of people and very rarely bites. It can carry rabies in some regions, so leave alone one that seems tame.'),
      guess('diet', list('Voles and mice', 'Rabbits', 'Birds', 'Insects', 'Fruit'), 0.92),
      guess('behaviour', text('Hunts by ear, then dives on mice hidden under the snow.'), 0.9),
      guess('history', text('Taken to Australia in the 1800s, where it threatens native animals.'), 0.9),
      guess('surprise', text('It may aim its jumps by the Earth’s magnetic field.'), 0.75),
      guess('culture', text('The trickster of folklore, from Reynard in Europe to Japan’s kitsune.'), 0.92),
      guess('encounter', text('Keep your distance, never feed it, and keep dogs leashed.'), 0.92),
      guess('form', text('Pointed muzzle, tall ears, white-tipped tail'), 0.95),
      guess('influences', text('It has stood for cunning in stories since the fables of Aesop.'), 0.9),
      guess('style', text('Orange, white and black'), 0.75),
      guess('remake', steps('Draw a wide triangle for the head.', 'Add two tall triangles for the ears.', 'Give it a long tail, white at the end.'), 0.85),
      guess('how', text('It hears mice under the snow, then pounces with its front paws.'), 0.85),
      guess('specs', text('42 teeth'), 0.85),
      guess('limits', text('Cannot outrun a hare for long'), 0.7),
      guess('rules', text('Hunting rules differ by country'), 0.85),
      guess('authenticity', text('Look for the white tail tip, which a gray fox lacks.'), 0.9),
      guess('collecting', text('Common. Silver and cross forms are rarer.'), 0.88),
      guess('demand', text('Once bred widely for its fur'), 0.85),
      guess('simple', text('A wild cousin of the dog that mostly hunts alone at night.'), 0.95),
      guess('analogy', text('A dog that hunts like a cat'), 0.88),
      guess('myth', text('A fox in daylight is not always sick. Many hunt by day.'), 0.9),
      guess('question', text('Why is its tail so big?'), 0.9, 'It helps with balance, keeps the fox warm like a blanket, and sends signals to others.'),
      peers([['Arctic fox', 'White in winter', null, 'Arctic fox'], ['Gray fox', 'Climbs trees', null, 'Gray fox'], ['Fennec fox', 'Huge ears', null, 'Fennec fox'], ['Coyote', 'Larger, longer legs', null, 'Coyote']]),
      guess('weight', { shape: 'range', low: 3, high: 14, unit: 'kg' }, 0.8, 'Northern foxes are the largest.'),
      guess('speed', { shape: 'quantity', amount: 50, unit: 'km/h' }, 0.7),
    ],
  },
  {
    id: 'nutella', label: 'Nutella jar', photo: '/demo/nutella.jpg', credit: 'Photo: -donald-, CC BY-SA 3.0',
    creditUrl: 'https://commons.wikimedia.org/wiki/File:Nutella_ak.jpg', target: { x: 0.335, y: 0.04, w: 0.215, h: 0.44 },
    identity: { name: 'Nutella', category: 'product', aisle: 'food', kind: 'hazelnut cocoa spread', brand: 'Ferrero', confidence: 0.99, couldAlsoBe: [], wikipediaTitle: 'Nutella', searchQuery: 'Nutella' },
    facts: [
      guess('care', text('Keep it at room temperature. It hardens in the fridge.'), 0.9),
      guess('history', text('It took the name Nutella in 1964.'), 0.92),
      guess('surprise', text('A fan started World Nutella Day in 2007.'), 0.88),
      guess('culture', text('A breakfast habit across Europe, and one of Italy’s best-known foods abroad.'), 0.88),
      guess('origin', text('Alba, in the Piedmont region of Italy'), 0.85),
      guess('form', text('Rounded jar, white lid, red name'), 0.88),
      guess('technique', text('Ground roasted hazelnuts, mixed with sugar, palm oil, cocoa and milk powder.'), 0.85),
      guess('influences', text('Descends from gianduja, the chocolate and hazelnut paste of Turin.'), 0.92),
      guess('remake', steps('Roast 200 g of hazelnuts, then rub off the skins.', 'Blend until they turn liquid, about 8 minutes.', 'Blend in 80 g of sugar and 25 g of cocoa.'), 0.88),
      guess('how', text('Palm oil is solid at room temperature, so the spread stays thick.'), 0.85),
      guess('limits', text('Hardens in the fridge'), 0.6),
      guess('authenticity', text('Labels differ by country, so an imported jar can still be genuine.'), 0.75),
      guess('condition', text('Check the date, and that the seal under the lid is unbroken.'), 0.9),
      guess('collecting', text('Common. People keep limited and personalised jars.'), 0.75),
      guess('demand', text('No resale value'), 0.8),
      guess('simple', text('A sweet spread of mostly sugar and palm oil, with some hazelnut.'), 0.95),
      guess('analogy', text('A jar more than half full of sugar'), 0.9),
      guess('myth', text('Not really a chocolate spread: it holds more hazelnut than cocoa.'), 0.9),
      guess('question', text('Why does the oil not float up?'), 0.88, 'Palm oil is solid at room temperature, so it holds everything together.'),
      guess('use', text('On bread, on pancakes, as a filling'), 0.9),
    ],
  },
]

const keep = (url: string, name: string) => keepIn(url, 'demo', name)

async function localise(id: string, facts: Fact[]) {
  await Promise.all(facts.map(async ({ value }) => {
    if (value.shape === 'places') value.tiles = (await Promise.all(value.tiles.map((t, i) => keep(t, `${id}-range-${i}`)))) as [string, string]
    // The film itself is only fetched when somebody plays it. Its still picture is there from the start.
    if (value.shape === 'video' && value.poster) value.poster = await keep(value.poster, `${id}-film`)
    if (value.shape === 'peers') await Promise.all(value.peers.map(async (p, i) => { if (p.image) p.image = await keep(p.image, `${id}-peer-${i}`) }))
  }))
}

await mkdir('public/demo/img', { recursive: true })
const NAMED_AT = 650
await Promise.all(SCENES.map(async ({ identity, parts, facts, ...scene }) => {
  const live: VoiEvent[] = []
  await retrieve(identity, (e) => live.push(e))
  const failed = live.filter((e) => e.t === 'source' && e.state !== 'working' && e.state !== 'ok')
  if (failed.length) throw new Error(`${scene.id}: ${JSON.stringify(failed)}. Recording stopped so an incomplete demo is not saved.`)

  // Neighbours named by hand get their pictures from the same place as live ones.
  for (const { value } of facts) {
    if (value.shape !== 'peers') continue
    await picturesFor(value.peers, (found) => value.peers.forEach((p) => Object.assign(p, found[p.name])))
    await Promise.all(value.peers.map(async (p, i) => { if (p.image) p.image = await keep(p.image, `${scene.id}-near-${i}`) }))
  }
  // The best few are enough, and the demo stays small.
  let kept = 0
  for (const e of live) {
    if (e.t !== 'views') continue
    e.views = e.views.slice(0, Math.max(0, 5 - kept))
    await Promise.all(e.views.map(async (v, i) => { v.src = await keep(v.src, `${scene.id}-view-${kept + i}`) }))
    kept += e.views.length
  }
  await localise(scene.id, live.flatMap((e) => (e.t === 'facts' ? e.facts : [])))
  const order = new Map<string, number>()
  const paced = live.map((e): VoiEvent => {
    if (!('ms' in e)) return e
    if (e.t === 'source' && e.state === 'working') return { ...e, ms: NAMED_AT + 20 }
    const key = e.t === 'source' ? e.id : (e.t === 'facts' && e.facts[0].source?.name) || e.t
    if (!order.has(key)) order.set(key, order.size)
    return { ...e, ms: NAMED_AT + 350 + order.size * 170 }
  })
  const events: VoiEvent[] = [{ t: 'identity', identity, ms: NAMED_AT }, ...paced]
  if (parts) events.push({ t: 'facts', facts: [{ topic: 'parts', label: 'Parts', confidence: 0.9, value: { shape: 'parts', parts } }], ms: NAMED_AT + 220 })
  facts.forEach((fact, i) => events.push({ t: 'facts', facts: [fact], ms: NAMED_AT + 300 + i * 60 }))
  events.sort((a, b) => ('ms' in a ? a.ms : 0) - ('ms' in b ? b.ms : 0))
  events.push({ t: 'done', ms: ('ms' in events.at(-1)! ? (events.at(-1) as { ms: number }).ms : 0) + 50 })
  await writeFile(`public/demo/${scene.id}.json`, JSON.stringify({ ...scene, events } satisfies DemoScene, null, 1))
  console.log(scene.id, events.flatMap((e) => (e.t === 'facts' ? e.facts.map((f) => f.topic) : [])).join(' '))
}))

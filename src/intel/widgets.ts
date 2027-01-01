import type { SemanticType } from '../../shared/semantics.ts'
import { TOPICS } from '../../shared/topics.ts'
import type { Fact } from '../../shared/types.ts'

export type WidgetId =
  | 'safety' | 'scale' | 'map' | 'parts' | 'profile' | 'breakdown' | 'network' | 'timeline' | 'player' | 'gallery'
  | 'comparison' | 'market' | 'mechanism' | 'metrics' | 'creator' | 'colours' | 'identity' | 'insight'

/** What a widget offers and what it asks for in return, each 0 to 1. */
export interface Widget {
  label: string
  /** Meanings it can be built from. */
  needs: SemanticType[]
  /** How much there is to do with it, beyond reading. */
  interaction: number
  /** How much of the screen it takes. */
  space: number
  /** Work for the browser and for others to deliver it: maps, films and long lists cost, text does not. */
  cost: number
  /** It has to be fetched before it can be seen or heard. */
  slow?: boolean
  /** Shows a shape, not words. For viewers who prefer one over the other. */
  visual: number
  /** Said when nothing fits. */
  missing: string
  /** Why this fact makes the widget possible, or null when it does not. */
  detect: (fact: Fact) => string | null
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const type = (f: Fact) => TOPICS[f.topic]?.type
const when = (test: boolean, why: string) => (test ? why : null)

/**
 * Every way of showing something, in the order they are tried. The first one that can use a fact gets it,
 * so special ones stand before general ones. No category is mentioned here, and adding one means adding a row.
 */
export const WIDGETS: Record<WidgetId, Widget> = {
  safety: {
    label: 'Safety and fit', needs: ['safety'], interaction: 0.3, space: 0.35, cost: 0, visual: 0.6,
    missing: 'No hazards, allergens, rules or limits are known.',
    detect: (f) => when(type(f) === 'safety', TOPICS[f.topic]?.safety ? 'Information about risk is available.' : 'Limits, rules or compatibility are known.'),
  },
  player: {
    label: 'Player', needs: ['media.audio', 'media.video'], interaction: 1, space: 0.6, cost: 0.4, slow: true, visual: 0.8,
    missing: 'No recording that may be played was found.',
    detect: ({ value: v }) =>
      v.shape === 'tracks' ? when(v.tracks.some((t) => t.preview), `${n(v.tracks.filter((t) => t.preview).length, 'song')} can be played here.`)
        : v.shape === 'recordings' ? `${n(v.sounds.length, 'free recording')} found.` : v.shape === 'video' ? 'A free film of exactly this was found.' : null,
  },
  map: {
    label: 'Map', needs: ['geolocation'], interaction: 0.8, space: 0.7, cost: 0.4, slow: true, visual: 1,
    missing: 'No reliable geographic information is available.',
    detect: ({ value: v }) => (v.shape === 'places' ? (v.count ? `${v.count.toLocaleString('en')} recorded sightings.` : 'Recorded sightings are available.') : v.shape === 'point' ? 'Its exact position is known.' : null),
  },
  parts: {
    label: 'Parts and structure', needs: ['composition'], interaction: 0.9, space: 0.7, cost: 0.1, visual: 1,
    missing: 'No parts could be placed on the picture, and no structure is known.',
    detect: ({ value: v }) => (v.shape === 'parts' ? `${n(v.parts.length, 'part')} placed on the object.` : v.shape === 'molecule' ? `The positions of ${v.atoms.length} atoms are known.` : null),
  },
  timeline: {
    label: 'Timeline', needs: ['time'], interaction: 0.7, space: 0.6, cost: 0.05, visual: 0.8,
    missing: 'Fewer than two dated events are known.',
    detect: ({ value: v }) => (v.shape === 'timeline' ? when(v.moments.length > 1, `${n(v.moments.length, 'dated event')} between ${v.moments[0].year} and ${v.moments.at(-1)?.year}.`) : null),
  },
  scale: {
    label: 'Scale', needs: ['measurement'], interaction: 0.3, space: 0.4, cost: 0.05, visual: 1,
    missing: 'Its real size is not known.',
    detect: ({ value: v, source }) => (v.shape === 'size' ? `Its size is ${source ? 'recorded' : 'estimated'}, so it can stand beside something familiar.` : null),
  },
  breakdown: {
    label: 'Composition', needs: ['composition'], interaction: 0.4, space: 0.4, cost: 0, visual: 0.7,
    missing: 'No list of ingredients or materials is available.',
    detect: (f) => when(type(f) === 'composition' && f.value.shape === 'list', f.value.shape === 'list' ? `${n(f.value.items.length, 'constituent')}${f.value.items.some((i) => i.share) ? ', some with their share' : ''}.` : ''),
  },
  profile: {
    label: 'Profile', needs: ['rating'], interaction: 0.4, space: 0.4, cost: 0, visual: 0.9,
    missing: 'No grade by an established method exists for it.',
    detect: (f) => (f.value.shape === 'bars' ? `${n(f.value.bars.length, 'value')} with published limits.` : when(f.value.shape === 'level', 'Graded by an established method.')),
  },
  comparison: {
    label: 'Comparison', needs: ['relationship', 'price'], interaction: 0.9, space: 0.8, cost: 0.3, visual: 0.9,
    missing: 'No similar things share a measure they can be compared on.',
    detect: ({ value: v }) => (v.shape === 'peers' && v.axis && v.peers.filter((p) => p.value !== undefined).length > 1 ? `${v.peers.length} similar things share one measure: ${v.axis.label}.` : null),
  },
  gallery: {
    label: 'Neighbours and pictures', needs: ['relationship', 'media.image'], interaction: 0.8, space: 0.7, cost: 0.3, slow: true, visual: 1,
    missing: 'No related things or free pictures were found.',
    detect: ({ value: v }) => (v.shape === 'peers' ? `${n(v.peers.length, 'related thing')} to look at next.` : v.shape === 'media' ? `${n(v.images.length, 'free picture')}.` : null),
  },
  network: {
    label: 'Connections', needs: ['relationship'], interaction: 0.8, space: 0.5, cost: 0.05, visual: 0.8,
    missing: 'Too few connections to other people or things are known.',
    detect: ({ value: v, topic }) => (v.shape === 'relations' ? `${n(v.items.length, 'connection')} known.` : v.shape === 'sequence' && topic === 'lineage' ? `A family tree of ${v.items.length} steps.` : null),
  },
  market: {
    label: 'Market value', needs: ['price'], interaction: 0.3, space: 0.3, cost: 0, visual: 0.4,
    missing: 'No price or anything about its value was found.',
    detect: (f) => when(type(f) === 'price', f.topic === 'price' ? (f.source ? 'Listings with a date are available.' : 'Only an estimate of the price is available.') : 'What decides its value is known.'),
  },
  metrics: {
    label: 'Quick metrics', needs: ['measurement', 'time'], interaction: 0.2, space: 0.25, cost: 0, visual: 0.5,
    missing: 'No measurements are available.',
    detect: (f) => (f.value.shape === 'figures' ? `${n(f.value.items.length, 'measurement')} belong together.` : when(type(f) === 'measurement' || f.value.shape === 'quantity' || f.value.shape === 'range', 'A measurement is available.')),
  },
  mechanism: {
    label: 'How to', needs: ['instruction'], interaction: 0.4, space: 0.45, cost: 0, visual: 0.3,
    missing: 'Nothing is known about how it works or is used.',
    detect: (f) => when(type(f) === 'instruction', f.value.shape === 'sequence' ? `${n(f.value.items.length, 'step')} to follow.` : 'How it works or is used is known.'),
  },
  colours: {
    label: 'Colours', needs: ['media.image'], interaction: 0.6, space: 0.5, cost: 0, visual: 1,
    missing: 'The picture is too small to read colours from.',
    detect: ({ value: v }) => (v.shape === 'palette' ? `${n(v.colours.length, 'colour')} read from the picture.` : null),
  },
  creator: {
    label: 'Creator and origin', needs: ['relationship', 'geolocation', 'time'], interaction: 0.2, space: 0.2, cost: 0, visual: 0.2,
    missing: 'Its maker and origin are not known.',
    detect: (f) => when(type(f) === 'relationship' || type(f) === 'geolocation', 'Who made it or where it comes from is known.'),
  },
  identity: {
    label: 'What it is', needs: ['identity'], interaction: 0.1, space: 0.35, cost: 0, visual: 0.1,
    missing: 'No description was found.',
    detect: (f) => when(type(f) === 'identity', 'A description is available.'),
  },
  insight: {
    label: 'Interesting facts', needs: ['insight', 'time'], interaction: 0.1, space: 0.35, cost: 0, visual: 0.1,
    missing: 'No stories or explanations were found.',
    // The last one takes everything, so a kind of fact nobody has thought of yet is still shown.
    detect: () => 'Something worth telling is known.',
  },
}

export const WIDGET_IDS = Object.keys(WIDGETS) as WidgetId[]

/** The one widget that shows a fact, and why it can. */
export function widgetFor(fact: Fact): { widget: WidgetId; why: string } {
  for (const id of WIDGET_IDS) {
    const why = WIDGETS[id].detect(fact)
    if (why) return { widget: id, why }
  }
  return { widget: 'insight', why: '' }
}

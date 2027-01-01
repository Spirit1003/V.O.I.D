/**
 * The five ways of looking. A mode never decides which facts exist, only which come first,
 * so any mode can replace any other at any moment without asking for anything again.
 */
export type ModeId = 'explorer' | 'creator' | 'specialist' | 'trader' | 'guide'

/**
 * How much there is to read at once: `nodes` in all, of which `sentences` are short texts. Nobody studies a page
 * that floats in front of them, but one with a single text felt empty. A film or a recording comes on top.
 */
export const DEPTHS = {
  quick: { label: 'Quick overview', nodes: 4, sentences: 1 },
  balanced: { label: 'Balanced', nodes: 6, sentences: 3 },
  deep: { label: 'More to read', nodes: 8, sentences: 4 },
} as const
export type Depth = keyof typeof DEPTHS

export interface Mode {
  label: string
  /** One word for what it is for. */
  aim: string
  question: string
  depth: Depth
  /** How much each topic matters here, 0 to 1. Topics left out matter very little. */
  weights: Record<string, number>
}

export const MODES: Record<ModeId, Mode> = {
  explorer: {
    label: 'Explorer', aim: 'Discover', question: 'What have I found, and what is its story?', depth: 'balanced',
    weights: {
      range: 1, place: 1, surprise: 0.95, status: 0.92, tracks: 0.9, sounds: 0.9, seen: 0.88, diet: 0.9, lifespan: 0.84, since: 0.84, origin: 0.82, timeline: 0.78, history: 0.76, film: 0.72,
      use: 0.62, culture: 0.74, encounter: 0.6, behaviour: 0.6, mood: 0.6, photos: 0.5, network: 0.5, related: 0.5, size: 0.5, peers: 0.45, maker: 0.45, summary: 0.45, speed: 0.4, parts: 0.3,
    },
  },
  creator: {
    label: 'Creator', aim: 'Make', question: 'How was it made, and what can I make from it?', depth: 'balanced',
    weights: {
      tracks: 1, palette: 1, remake: 0.955, sound: 0.95, materials: 0.94, samples: 0.93, credits: 0.9, form: 0.9, style: 0.88, ingredients: 0.84,
      network: 0.78, maker: 0.75, technique: 0.8, influences: 0.72, sounds: 0.6, photos: 0.6, peers: 0.48, parts: 0.45, related: 0.4, film: 0.4, structure: 0.4,
    },
  },
  specialist: {
    label: 'Specialist', aim: 'Understand', question: 'How exactly does it work?', depth: 'balanced',
    weights: {
      parts: 1, structure: 1, how: 0.96, measures: 0.95, lineage: 0.94, specs: 0.9, fits: 0.86, nutrients: 0.85, elements: 0.84, limits: 0.8, credits: 0.8, size: 0.76, seen: 0.7,
      ingredients: 0.72, materials: 0.72, weight: 0.7, sound: 0.7, care: 0.7, range: 0.62, speed: 0.62, gestation: 0.62, nutrition: 0.6, processing: 0.6, energy: 0.6,
      allergens: 0.58, sugar: 0.52, film: 0.5, rules: 0.5, lifespan: 0.5, tracks: 0.45,
    },
  },
  trader: {
    label: 'Trader', aim: 'Evaluate', question: 'Is it genuine, how rare is it, and what is it worth?', depth: 'balanced',
    weights: {
      peers: 1, price: 0.99, authenticity: 0.95, collecting: 0.94, rules: 0.8, since: 0.7, status: 0.68, condition: 0.8, demand: 0.7, maker: 0.62,
      fits: 0.5, timeline: 0.45, origin: 0.4,
    },
  },
  guide: {
    label: 'Guide', aim: 'Share', question: 'How do I explain it to someone else?', depth: 'balanced',
    weights: {
      simple: 1, analogy: 0.95, question: 0.92, size: 0.85, film: 0.75, myth: 0.86, use: 0.6, sounds: 0.56, photos: 0.55, tracks: 0.52, nutrients: 0.5, surprise: 0.48, encounter: 0.7,
      mood: 0.5, diet: 0.45, culture: 0.4, summary: 0.35, peers: 0.3,
    },
  },
}

export const MODE_IDS = Object.keys(MODES) as ModeId[]
export const FIRST_MODE: ModeId = 'explorer'
export const isMode = (x: unknown): x is ModeId => typeof x === 'string' && Object.hasOwn(MODES, x)

/** From here on a mode is worth asking the model about a topic. Less would be written, paid for, and never shown. */
export const ASKED = 0.7

/** Weight of a topic the mode does not mention. */
export const UNMENTIONED = 0.15

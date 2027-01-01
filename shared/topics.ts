import type { Interest, SemanticType } from './semantics.ts'
import type { CategoryId } from './types.ts'

interface Topic {
  label: string
  /** What it means, which decides whom it interests. */
  type: SemanticType
  /** Why somebody wants to know, the main reason first. */
  about: Interest[]
  /** What to ask the vision model for. Topics without it come from databases or from the picture itself. */
  ask?: string
  /** It tells something, so it is read as a sentence however short it is. A page has room for one. */
  tells?: boolean
  /** Shown in every mode, whatever its weights say. */
  safety?: boolean
}

export const TOPICS: Record<string, Topic> = {
  // Always
  mood: { type: 'safety', about: ['practical'], label: 'Mood', safety: true },
  danger: { type: 'safety', about: ['practical', 'scientific'], label: 'Danger to people', ask: 'animals: how dangerous it is to people', safety: true },
  hazard: { type: 'safety', about: ['practical'], label: 'Hazards', ask: 'things: how it can hurt someone', safety: true },
  allergens: { type: 'safety', about: ['practical'], label: 'Allergens', safety: true },
  summary: { type: 'identity', about: ['educational'], label: 'What it is', tells: true },
  photos: { type: 'media.image', about: ['scientific'], label: 'Elsewhere' },
  size: { type: 'measurement', about: ['technical', 'scientific'], label: 'Size' },
  // Story and place
  history: { type: 'time', about: ['historical'], label: 'Its story', tells: true, ask: 'the one event behind it, with its year' },
  surprise: { type: 'insight', about: ['surprising'], label: 'Surprising', tells: true, ask: 'the most unexpected true fact' },
  culture: { type: 'insight', about: ['historical'], label: 'What it means to people', tells: true, ask: 'its place in a culture, folklore or daily life, in one short sentence' },
  origin: { type: 'geolocation', about: ['historical'], label: 'From', ask: 'the place it comes from, under 5 words' },
  encounter: { type: 'instruction', about: ['practical'], label: 'Good to know', tells: true, ask: 'one practical tip for someone meeting or using it' },
  behaviour: { type: 'insight', about: ['scientific'], label: 'Behaviour', tells: true, ask: 'animals: how it behaves' },
  diet: { type: 'insight', about: ['scientific'], label: 'Eats', ask: 'animals: a list of what it eats, the 3 most important first' },
  range: { type: 'geolocation', about: ['scientific'], label: 'Where it lives' },
  status: { type: 'rating', about: ['scientific'], label: 'Conservation' },
  since: { type: 'time', about: ['historical'], label: 'Since' },
  use: { type: 'instruction', about: ['practical'], label: 'Used for' },
  place: { type: 'geolocation', about: ['practical', 'historical'], label: 'Where it stands' },
  timeline: { type: 'time', about: ['historical'], label: 'Through time' },
  related: { type: 'relationship', about: ['historical', 'educational'], label: 'Connected to' },
  network: { type: 'relationship', about: ['historical', 'creative'], label: 'Who and what is behind it' },
  film: { type: 'media.video', about: ['educational', 'surprising'], label: 'On film' },
  sounds: { type: 'media.audio', about: ['scientific', 'surprising'], label: 'Hear it' },
  /** Only when several frames of it were sent. */
  seen: { type: 'insight', about: ['scientific', 'surprising'], label: 'Seen in motion', tells: true },
  // Making
  palette: { type: 'media.image', about: ['creative'], label: 'Its colours' },
  form: { type: 'identity', about: ['creative'], label: 'Shape and texture', ask: 'what makes its shape and texture recognisable, under 7 words' },
  technique: { type: 'instruction', about: ['creative', 'technical'], label: 'How it is made', tells: true, ask: 'made things, never animals: how one is made, in one short sentence' },
  materials: { type: 'composition', about: ['technical', 'creative'], label: 'Made of', ask: 'made things, never animals: a list of up to 3 materials, the main one first' },
  style: { type: 'identity', about: ['creative'], label: 'Style', ask: 'its design language, movement or genre, under 5 words' },
  influences: { type: 'relationship', about: ['creative', 'historical'], label: 'Influences', tells: true, ask: 'made things, never animals: what it drew from, or what it inspired, in one short sentence' },
  remake: { type: 'instruction', about: ['creative', 'practical'], label: 'Make your own', ask: 'a list of 3 steps for a small project based on it, each under 9 words and starting with a verb' },
  maker: { type: 'relationship', about: ['historical'], label: 'Maker' },
  // Listening
  tracks: { type: 'media.audio', about: ['creative'], label: 'Listen' },
  credits: { type: 'relationship', about: ['creative'], label: 'Who made it' },
  sound: { type: 'insight', about: ['creative', 'technical'], label: 'Behind the sound', ask: 'music: the instruments and techniques that make its sound' },
  samples: { type: 'relationship', about: ['creative'], label: 'Samples', ask: 'music: a list of what it samples, and of well-known songs that sample it' },
  // Workings
  parts: { type: 'composition', about: ['technical'], label: 'Parts' },
  how: { type: 'instruction', about: ['technical', 'educational'], label: 'How it works', tells: true, ask: 'the working principle, precisely' },
  specs: { type: 'measurement', about: ['technical'], label: 'Key figures', ask: 'the one figure a professional would check first, with its unit, under 6 words' },
  limits: { type: 'safety', about: ['technical', 'practical'], label: 'Limits', ask: 'the one thing it cannot do, under 7 words' },
  care: { type: 'instruction', about: ['practical'], label: 'Care', tells: true, ask: 'the one thing that keeps it in good shape, or protects it' },
  rules: { type: 'safety', about: ['practical'], label: 'Rules', ask: 'the one law or protection that applies to it, under 7 words' },
  lineage: { type: 'relationship', about: ['scientific'], label: 'Family' },
  lifespan: { type: 'measurement', about: ['scientific'], label: 'Lifespan' },
  speed: { type: 'measurement', about: ['scientific'], label: 'Top speed' },
  gestation: { type: 'measurement', about: ['scientific'], label: 'Gestation' },
  weight: { type: 'measurement', about: ['technical'], label: 'Weight' },
  ingredients: { type: 'composition', about: ['practical'], label: 'Ingredients' },
  nutrition: { type: 'rating', about: ['practical'], label: 'Nutrition grade' },
  sugar: { type: 'measurement', about: ['practical'], label: 'Sugar' },
  energy: { type: 'measurement', about: ['practical'], label: 'Energy' },
  processing: { type: 'rating', about: ['practical'], label: 'Processing' },
  nutrients: { type: 'rating', about: ['practical', 'scientific'], label: 'In 100 g' },
  measures: { type: 'measurement', about: ['technical', 'scientific'], label: 'In numbers' },
  structure: { type: 'composition', about: ['scientific', 'technical'], label: 'Its molecule' },
  elements: { type: 'composition', about: ['scientific'], label: 'Elements by weight' },
  fits: { type: 'safety', about: ['practical', 'technical'], label: 'Works with', ask: 'made things: which mounts, media, refills or power it works with, under 8 words' },
  // Worth
  price: { type: 'price', about: ['commercial'], label: 'Price', ask: 'things only: the usual price range in USD' },
  authenticity: { type: 'identity', about: ['commercial'], label: 'Is it genuine?', tells: true, ask: 'the one mark or detail that tells a genuine one from a copy, or an animal from its lookalike' },
  condition: { type: 'price', about: ['commercial'], label: 'Condition', tells: true, ask: 'made things, never animals: the one defect to look for that lowers the value' },
  collecting: { type: 'price', about: ['commercial'], label: 'Rarity', ask: 'how rare it is, and the variant that stands out, under 8 words' },
  demand: { type: 'price', about: ['commercial'], label: 'Demand', ask: 'made things, never animals: who wants it, under 8 words' },
  peers: { type: 'relationship', about: ['commercial'], label: 'Alternatives' },
  // Telling
  simple: { type: 'insight', about: ['educational'], label: 'In plain words', tells: true, ask: 'an explanation a ten-year-old would understand' },
  analogy: { type: 'insight', about: ['educational'], label: 'Think of it as', ask: 'a comparison with something everyday, under 8 words' },
  myth: { type: 'insight', about: ['surprising', 'educational'], label: 'Common mistake', tells: true, ask: 'a widespread misconception, corrected in one short sentence' },
  question: { type: 'insight', about: ['surprising', 'educational'], label: 'Ask them', ask: 'text: a question that makes people curious, under 8 words. detail: its answer' },
}

export const topicLabel = (topic: string) => TOPICS[topic]?.label ?? topic

interface Category {
  label: string
  weights: Record<string, number>
}

/** Which topics suit a category, 0 to 1. The mode matters more. Adding a category means adding a row. */
export const CATEGORIES: Record<CategoryId, Category> = {
  object: {
    label: 'Object',
    weights: {
      parts: 1, how: 0.96, summary: 0.86, since: 0.8, materials: 0.74, hazard: 0.6, history: 0.8,
      maker: 0.62, use: 0.6, care: 0.56, origin: 0.5, size: 0.48, price: 0.44, photos: 0.4, peers: 0.72,
      collecting: 0.36, weight: 0.34,
    },
  },
  product: {
    label: 'Product',
    weights: {
      peers: 1, price: 0.98, nutrition: 0.92, ingredients: 0.9, sugar: 0.8, allergens: 0.78, processing: 0.66,
      summary: 0.62, maker: 0.56, energy: 0.54, how: 0.52, materials: 0.5, hazard: 0.6, since: 0.44, origin: 0.42,
      care: 0.4, parts: 0.5, history: 0.34, collecting: 0.36, photos: 0.2, size: 0.3, weight: 0.3,
    },
  },
  animal: {
    label: 'Animal',
    weights: {
      range: 1, danger: 0.97, status: 0.93, size: 0.88, diet: 0.8, lifespan: 0.74, behaviour: 0.7, summary: 0.64,
      speed: 0.6, lineage: 0.56, photos: 0.5, weight: 0.46, gestation: 0.4, parts: 0.35, peers: 0.72,
    },
  },
  music: {
    label: 'Music',
    weights: {
      tracks: 1, credits: 0.95, sound: 0.92, samples: 0.9, style: 0.86, history: 0.9, collecting: 0.95, since: 0.8, maker: 0.8, summary: 0.7,
      influences: 0.85, culture: 0.8, authenticity: 0.8, condition: 0.8, price: 0.8, peers: 0.8, palette: 0.4, photos: 0.3, form: 0.2, materials: 0.1,
      hazard: 0.1, how: 0.2, care: 0.4,
    },
  },
  person: {
    label: 'Person',
    weights: {
      mood: 1, encounter: 0.95, form: 0.95, style: 0.92, culture: 0.92, palette: 0.92, materials: 0.85, technique: 0.8, remake: 0.85, peers: 0.8, price: 0.7,
      size: 0.8, simple: 0.7, parts: 0.4, how: 0.05, specs: 0.05, summary: 0.05, hazard: 0.1, care: 0.2, rules: 0.05,
    },
  },
}

export const DEFAULT_WEIGHT = 0.6

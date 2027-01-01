/**
 * What a fact means, as opposed to what form its value has. The form (`Value['shape']`) decides how it is
 * drawn. The meaning decides who cares about it. To add a meaning, add a row here and use it in `topics.ts`.
 */
export const SEMANTICS = {
  identity: 'What it is',
  measurement: 'Measurements',
  geolocation: 'Places',
  time: 'Dates and history',
  composition: 'What it is made of',
  relationship: 'People and connections',
  price: 'Worth',
  rating: 'Grades and status',
  'media.audio': 'Sound',
  'media.image': 'Pictures and colours',
  'media.video': 'Film',
  instruction: 'How to',
  safety: 'Safety and fit',
  insight: 'Stories and meaning',
} as const
export type SemanticType = keyof typeof SEMANTICS
export const SEMANTIC_TYPES = Object.keys(SEMANTICS) as SemanticType[]

/** Why somebody wants to know. Tells apart facts with the same meaning: a price and a rarity, a myth and a custom. */
export const INTERESTS = {
  practical: 'Practical',
  educational: 'Educational',
  historical: 'Historical',
  technical: 'Technical',
  commercial: 'Commercial',
  creative: 'Creative',
  scientific: 'Scientific',
  surprising: 'Surprising',
} as const
export type Interest = keyof typeof INTERESTS
export const INTEREST_IDS = Object.keys(INTERESTS) as Interest[]

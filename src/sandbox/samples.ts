import type { Fact, Figure, Identity, View } from '../../shared/types.ts'
import type { Rect } from '../world/mapping.ts'

/** Everything known about one thing at one moment. It never changes, so two experiments can be compared. */
export interface Dataset {
  id: string
  label: string
  /** `recorded`: sources asked when it was made. `frozen`: taken from a look of the viewer's own. */
  origin: 'recorded' | 'frozen'
  /** YYYY-MM-DD. */
  made: string
  identity: Identity
  facts: Fact[]
  views: View[]
  figure: Figure | null
  photo?: string
  /** The part of the photo that is used, 0 to 1. */
  crop?: Rect
  /** Shown as it is, without looking for an edge. */
  whole?: boolean
  credit?: string
  creditUrl?: string
}

/** In the order of the list. The files are made by `scripts/record-samples.ts`. */
export const SAMPLES: [string, string][] = [
  ['album', 'Album'], ['animal', 'Animal'], ['perfume', 'Perfume'], ['camera', 'Camera'], ['food', 'Food product'],
  ['chemical', 'Chemical substance'], ['building', 'Building'], ['antique', 'Antique collectible'], ['unknown', 'Unknown object'],
]

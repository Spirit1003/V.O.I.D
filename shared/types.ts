/** The contract between retrieval, prioritisation and the interface. */

export type CategoryId = 'object' | 'product' | 'animal' | 'music' | 'person'

export interface Identity {
  name: string
  category: CategoryId
  /** What sort of thing it is, in plain words: "stovetop coffee maker". */
  kind: string
  confidence: number
  couldAlsoBe: string[]
  /** Who makes it. For music, the artist. */
  brand?: string
  scientificName?: string
  wikipediaTitle?: string
  /** Best words for a shop or catalogue search. */
  searchQuery?: string
  /** False when the picture does not support any name. */
  clear?: boolean
  /** What can literally be seen, before any interpretation. */
  visible?: string
  /** What carries it, when it is a picture of something: "phone screen". */
  shownOn?: string
  /** Measured by its length, so it is best shown from the side. */
  lying?: boolean
  aisle?: 'food' | 'beauty' | 'other'
  code?: string
  /** `checking`: a second look is trying to disprove it. `held`: it survived. */
  check?: 'checking' | 'held'
  /** The first name given, when the second look replaced it. */
  corrected?: string
  /** A picture to stand in for the object when there is no camera frame of it. */
  image?: string
}

export interface Source {
  name: string
  url?: string
}

export interface Part {
  name: string
  role: string
  /** Normalised position. Relative to the crop from the server, to the frame once in the client. */
  x: number
  y: number
}

export interface Peer {
  name: string
  /** Barcode, when known. Finds the exact product again. */
  code?: string
  image?: string
  /** Position on the shared axis, when known. */
  value?: number
  note?: string
  url?: string
  /** Who made the picture. */
  credit?: string
  creditUrl?: string
  wikipediaTitle?: string
}

export interface MediaItem {
  src: string
  credit: string
  href?: string
}

/** The shape of this sort of thing, for when the viewer's picture does not show all of it. */
export interface Figure {
  paths: string[]
  transform?: string
  credit: string
  href?: string
}

/** Another picture of the same thing, which can stand in for the viewer's own. */
export interface View extends MediaItem {
  /** What sets this one apart: "1973 Carrera RS". */
  caption?: string
  /** Its own title names the thing, so it may replace a poor picture without being asked. */
  exact?: boolean
  /** Another moment of the viewer's own film or camera. */
  own?: boolean
  /** Shown whole, such as a record sleeve. Otherwise the object is cut out of it. */
  whole?: boolean
}

export interface Track {
  name: string
  seconds?: number
  /** A short extract that can be played. */
  preview?: string
}

/** Something that happened, by year. */
export interface Moment {
  year: number
  text: string
  /** Missing when a model said so. */
  source?: Source
}

/** Somebody or something connected to the object, and how. */
export interface Relation { name: string; how: string }

/** A recording of the thing itself. */
export interface Recording extends MediaItem { name: string; preview: string }

export interface Atom { symbol: string; x: number; y: number }

/** An amount per 100 g, judged against published limits. */
export interface Measured { name: string; amount: number; unit: string; low: number; high: number }

export type Value =
  | { shape: 'quantity'; amount: number; unit: string }
  | { shape: 'range'; low: number; high: number; unit: string }
  | { shape: 'level'; steps: string[]; at: number; tone: 'status' | 'neutral'; /** Too important to wait until somebody opens it. */ note?: string }
  | { shape: 'list'; items: { name: string; share?: number }[] }
  | { shape: 'sequence'; items: string[] }
  | { shape: 'text'; text: string }
  | { shape: 'size'; metres: number; axis: 'height' | 'length'; /** The other dimension. */ across?: number }
  | { shape: 'media'; images: MediaItem[] }
  | { shape: 'palette'; colours: { hex: string; share: number }[] }
  | { shape: 'parts'; parts: Part[] }
  | { shape: 'tracks'; tracks: Track[] }
  | { shape: 'places'; tiles: [string, string]; count?: number }
  | { shape: 'timeline'; moments: Moment[] }
  | { shape: 'relations'; items: Relation[] }
  | { shape: 'point'; lat: number; lon: number; name?: string }
  | { shape: 'recordings'; sounds: Recording[] }
  | { shape: 'video'; src: string; poster?: string; seconds?: number; credit: string; href?: string }
  | { shape: 'molecule'; formula: string; atoms: Atom[]; bonds: [number, number, number][] }
  | { shape: 'bars'; bars: Measured[]; basis: string }
  | { shape: 'figures'; items: { topic: string; label: string; value: Extract<Value, { shape: 'quantity' | 'range' }> }[] }
  | { shape: 'peers'; axis?: PeerAxis; self?: number; peers: Peer[] }

export interface PeerAxis {
  /** The topic this measure already shows, so it is not repeated beside the shelf. */
  topic?: string
  label: string
  unit: string
  better: 'low' | 'high'
}

export type Shape = Value['shape']

export interface Fact {
  /** Semantic key. Drives weighting and merging. */
  topic: string
  label: string
  value: Value
  /** Shown when the fact is attended. */
  detail?: string
  /** Missing means the model said so and nothing confirmed it. */
  source?: Source
  /** How surely this belongs to the object. How good the source is and how old the data is are kept apart from it. */
  confidence: number
  /** The day the source was asked, as YYYY-MM-DD. */
  retrieved?: string
  /** The day the data itself is from, when it can go out of date. */
  asOf?: string
  /** Read from the viewer's own frames: at which seconds, and whether it is visible there or was concluded by comparing them. */
  seen?: { at: number[]; concluded: boolean }
  /** What another source said about the same thing, when it clearly disagrees. */
  disputed?: string
}

/** `partial`: it answered, but something it was asked for failed. */
export type SourceState = 'working' | 'ok' | 'empty' | 'partial' | 'failed'

/** One service doing one job. Several jobs can share a name, and are then shown as one service. */
export interface Api {
  id: string
  name: string
  /** What it is asked for, in a few words. */
  gives: string
}

/** Tokens a model read and wrote. */
export interface Spent { in: number; out: number }

export type VoiEvent =
  /** `replaces`: the earlier name was wrong, so everything said about it goes. */
  | { t: 'identity'; identity: Identity; replaces?: boolean; ms: number }
  /** Pictures for things already named in a `peers` fact, by name. */
  | { t: 'pictures'; pictures: Record<string, { image: string; credit?: string; creditUrl?: string }>; ms: number }
  | { t: 'facts'; facts: Fact[]; ms: number }
  | { t: 'views'; views: View[]; ms: number }
  | { t: 'figure'; figure: Figure; ms: number }
  /** `detail`: why it failed, in words for the viewer. */
  | ({ t: 'source'; state: SourceState; detail?: string; spent?: Spent; ms: number } & Partial<Pick<Api, 'gives'>> & Omit<Api, 'gives'>)
  | { t: 'error'; code: ErrorCode; message: string }
  | { t: 'done'; ms: number }

export type ErrorCode = 'no-key' | 'bad-key' | 'quota' | 'unrecognised' | 'unclear' | 'upstream' | 'bad-request' | 'online'

export interface Health {
  vision: boolean
  model: string | null
  /** The company and service that receives what is picked out. */
  sentTo: string | null
}

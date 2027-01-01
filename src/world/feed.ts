import type { Fact, VoiEvent } from '../../shared/types.ts'
import type { Film } from '../media/film.ts'
import type { Dataset } from '../sandbox/samples.ts'
import type { Rect, Size } from './mapping.ts'

interface Source {
  /** Tells two sources apart, also two of the same kind. */
  id: string
  /** Called when another source takes over. What was imported can be opened again afterwards. */
  stop: () => void
}

/**
 * What the world is being seen through. Everything after it works on frames and does not care which one it is:
 * following needs one that moves, and only a film has a time that can be gone back to.
 */
export type Feed = Source & (
  | { kind: 'camera'; element: HTMLVideoElement }
  /** A photograph standing in for a camera. */
  | { kind: 'demo'; element: HTMLImageElement; scene: DemoScene }
  | { kind: 'image'; element: HTMLCanvasElement; name: string; /** A soft copy, to fill what the picture does not. */ backdrop: HTMLCanvasElement }
  | { kind: 'video'; element: HTMLVideoElement; name: string; backdrop: HTMLCanvasElement; film: Film }
)
export type Moving = Extract<Feed, { element: HTMLVideoElement }>
export type Imported = Extract<Feed, { backdrop: HTMLCanvasElement }>

export const moves = (feed: Feed): feed is Moving => feed.kind === 'camera' || feed.kind === 'video'
export const isImported = (feed: Feed): feed is Imported => feed.kind === 'image' || feed.kind === 'video'
/** Where a film is. Null for everything that has no timeline. */
export const secondsIn = (feed: Feed) => (feed.kind === 'video' ? feed.element.currentTime : null)

export interface DemoScene {
  id: string
  label: string
  photo: string
  credit: string
  creditUrl: string
  /** Where the known object is, in normalised frame coordinates. */
  target: Rect
  /** Recorded answers. Part positions are in frame coordinates. */
  events: VoiEvent[]
}

export const feedSize = (feed: Feed): Size =>
  moves(feed) ? { w: feed.element.videoWidth, h: feed.element.videoHeight }
    : feed.kind === 'image' ? { w: feed.element.width, h: feed.element.height } : { w: feed.element.naturalWidth, h: feed.element.naturalHeight }

export function snapshot(feed: Feed): HTMLCanvasElement {
  const { w, h } = feedSize(feed)
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  out.getContext('2d')!.drawImage(feed.element, 0, 0)
  return out
}

let cameras = 0

export class CameraError extends Error {}

export async function openCamera(): Promise<Feed> {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('This browser only allows a camera on localhost or a secure (https) address.')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: { ideal: 'environment' } },
    })
  } catch (error) {
    const name = (error as DOMException).name
    throw new CameraError(
      name === 'NotAllowedError' ? 'Camera access is blocked. Allow it from the icon in the address bar, then try again.'
        : name === 'NotFoundError' ? 'No camera was found. Connect one and try again, or use the demo.'
        : name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.'
        : 'The camera could not start. Try again, or use the demo.',
    )
  }
  const element = document.createElement('video')
  element.muted = true
  element.playsInline = true
  element.srcObject = stream
  await element.play()
  return { id: `camera-${++cameras}`, kind: 'camera', element, stop: () => stream.getTracks().forEach((t) => t.stop()) }
}

export const DEMO_IDS = ['moka', 'fox', 'nutella'] as const

/** Samples of the sandbox that can also be looked at, with where the object is in the part of the photo that is used. */
const SAMPLE_TARGETS: Record<string, Rect> = {
  camera: { x: 0.1, y: 0.17, w: 0.78, h: 0.82 }, animal: { x: 0.2, y: 0.13, w: 0.57, h: 0.85 }, building: { x: 0.2, y: 0.065, w: 0.59, h: 0.86 },
  perfume: { x: 0.1, y: 0.05, w: 0.8, h: 0.79 }, chemical: { x: 0.175, y: 0.04, w: 0.69, h: 0.89 }, antique: { x: 0, y: 0, w: 1, h: 1 },
  unknown: { x: 0.05, y: 0.05, w: 0.92, h: 0.9 }, album: { x: 0, y: 0, w: 1, h: 1 },
}
export const SAMPLE_IDS = Object.keys(SAMPLE_TARGETS)

const WIDE: Size = { w: 1600, h: 900 }
const NAMED_AT = 650

/** A photo of any shape in a frame as wide as a camera's, on a soft copy of itself, or on a plain table when all of it is the object. */
function widened(photo: HTMLImageElement, { x, y, w, h }: Rect, whole: boolean) {
  const [pw, ph] = [w * photo.naturalWidth, h * photo.naturalHeight]
  const out = Object.assign(document.createElement('canvas'), { width: WIDE.w, height: WIDE.h })
  const g = out.getContext('2d')!
  const draw = (r: Rect) => g.drawImage(photo, x * photo.naturalWidth, y * photo.naturalHeight, pw, ph, r.x, r.y, r.w, r.h)
  const k = (whole ? 0.72 : 1) * Math.min(WIDE.w / pw, WIDE.h / ph)
  const place = { x: (WIDE.w - pw * k) / 2, y: (WIDE.h - ph * k) / 2, w: pw * k, h: ph * k }
  if (whole) {
    g.fillStyle = '#b9b2a6'
    g.fillRect(0, 0, WIDE.w, WIDE.h)
  } else {
    const c = Math.max(WIDE.w / pw, WIDE.h / ph) * 1.15
    g.filter = 'blur(38px)'
    draw({ x: (WIDE.w - pw * c) / 2, y: (WIDE.h - ph * c) / 2, w: pw * c, h: ph * c })
    g.filter = 'none'
  }
  draw(place)
  return { out, place: { x: place.x / WIDE.w, y: place.y / WIDE.h, w: place.w / WIDE.w, h: place.h / WIDE.h } }
}

/** The answers of a sample, told one after another like a live look. */
function replayOf({ identity, facts, views, figure }: Dataset): VoiEvent[] {
  const events: VoiEvent[] = [{ t: 'identity', identity, ms: NAMED_AT }]
  facts.forEach((fact, i) => events.push({ t: 'facts', facts: [fact], ms: NAMED_AT + 200 + i * 60 }))
  const end = NAMED_AT + 300 + facts.length * 60
  for (const name of new Set(facts.flatMap((f) => f.source?.name ?? []))) events.push({ t: 'source', id: name, name, state: 'ok', ms: end })
  if (views.length) events.push({ t: 'views', views, ms: end })
  if (figure) events.push({ t: 'figure', figure, ms: end })
  return [...events, { t: 'done', ms: end + 50 }]
}

async function openSampleScene(id: string): Promise<Feed> {
  const data: Dataset = await fetch(`/sandbox/${id}.json`).then((r) => r.json())
  const photo = await loadImage(data.photo!).catch(() => { throw new Error('This picture is on another site and could not be loaded. Check your connection.') })
  const { out, place } = widened(photo, data.crop ?? { x: 0, y: 0, w: 1, h: 1 }, id === 'album' || id === 'antique')
  const inFrame = (r: Rect): Rect => ({ x: place.x + r.x * place.w, y: place.y + r.y * place.h, w: r.w * place.w, h: r.h * place.h })
  const facts = data.facts.map((f): Fact => f.value.shape !== 'parts' ? f : {
    ...f, value: { shape: 'parts', parts: f.value.parts.map((p) => ({ ...p, x: place.x + p.x * place.w, y: place.y + p.y * place.h })) },
  })
  const src = out.toDataURL('image/jpeg', 0.92)
  const scene: DemoScene = {
    id, label: data.label, photo: src, credit: data.credit ?? '', creditUrl: data.creditUrl ?? '', target: inFrame(SAMPLE_TARGETS[id]), events: replayOf({ ...data, facts }),
  }
  return { id, kind: 'demo', scene, element: await loadImage(src), stop: () => {} }
}

export async function openDemo(id: string): Promise<Feed> {
  if (id in SAMPLE_TARGETS) return openSampleScene(id)
  const scene: DemoScene = await fetch(`/demo/${id}.json`).then((r) => r.json())
  return { id, kind: 'demo', scene, element: await loadImage(scene.photo), stop: () => {} }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image()
  // Needed to read pixels back from a picture on another host.
  image.crossOrigin = 'anonymous'
  image.src = src
  return image.decode().then(() => image)
}

export function canvasFrom(image: HTMLImageElement): HTMLCanvasElement {
  const k = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight))
  const out = document.createElement('canvas')
  out.width = Math.round(image.naturalWidth * k)
  out.height = Math.round(image.naturalHeight * k)
  out.getContext('2d')!.drawImage(image, 0, 0, out.width, out.height)
  return out
}

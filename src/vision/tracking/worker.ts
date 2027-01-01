import type { InteractiveSegmenter, ObjectDetector } from '@mediapipe/tasks-vision'
import type { Point } from '../../world/mapping.ts'
import { doubtOf, type Mask, traceOutline } from '../outline.ts'
import { sharpness } from '../quality.ts'
import { greyOf, type Pyramid, pyramidOf } from './flow.ts'
import type { Ask, Sampled, Tell } from './messages.ts'
import { movingThings } from './motion.ts'
import { type Engines, Perception, SMALL } from './perception.ts'
import { BUDGETS } from './policy.ts'
import { coloursIn } from './look.ts'
import { type Found, iou, type Tracked, Tracker } from './tracker.ts'

/*
 * Everything that has to happen for each frame happens here, so that the page stays smooth
 * however long a model takes. Nothing leaves this computer.
 */

const tell = (message: Tell) => postMessage(message)
const engines: Engines<ImageBitmap> = { detect: null, trace: null }
const perception = new Perception(engines, BUDGETS.balanced)

async function start(base: string) {
  const { FilesetResolver, InteractiveSegmenter, ObjectDetector } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks(`${base}/mediapipe`, true)
  /** The loader hands over its module only once, so each model loads it under another address. */
  const filesFor = (model: string) => ({ ...files, wasmLoaderPath: `${files.wasmLoaderPath}?${model}-${++loads}` })
  let loads = 0
  /** The first run compiles shaders, which takes seconds, so it is done before anybody waits for it. */
  const blank = new OffscreenCanvas(64, 64)
  blank.getContext('2d')!.fillRect(0, 0, 64, 64)
  const first = async <T>(make: (delegate: 'GPU' | 'CPU') => Promise<T>, check: (made: T) => void): Promise<T | null> => {
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        const made = await make(delegate)
        check(made)
        return made
      } catch (error) {
        console.warn(`Following is limited: a model does not run on the ${delegate}.`, error)
      }
    }
    return null
  }
  const detector = await first(
    (delegate) => ObjectDetector.createFromOptions(filesFor('detector'), { baseOptions: { modelAssetPath: `${base}/efficientdet_lite0.tflite`, delegate }, canvas: new OffscreenCanvas(64, 64), runningMode: 'IMAGE', scoreThreshold: 0.25, maxResults: 14 }),
    (d) => d.detect(blank),
  )
  if (detector) engines.detect = guarded('detect', (image) => detect(detector, image), [])
  const segmenter = await first(
    (delegate) => InteractiveSegmenter.createFromOptions(filesFor('segmenter'), { baseOptions: { modelAssetPath: `${base}/magic_touch.tflite`, delegate }, canvas: new OffscreenCanvas(64, 64), outputConfidenceMasks: true, outputCategoryMask: false }),
    (s) => s.segment(blank, { keypoint: { x: 0.5, y: 0.5 } }).close(),
  )
  if (segmenter) engines.trace = guarded('trace', (image, at: Point) => trace(segmenter, image, at), null)
}

/** A model can stop working in the middle, as when the graphics chip is taken away. After a few failures it is left alone, and following goes on with what remains. */
function guarded<R, More extends unknown[]>(name: keyof typeof engines, run: (image: ImageBitmap, ...more: More) => R, nothing: R) {
  let failures = 0
  return (image: ImageBitmap, ...more: More): R => {
    try {
      const out = run(image, ...more)
      failures = 0
      return out
    } catch (error) {
      if (++failures === 3) {
        engines[name] = null
        console.warn(`Following goes on without "${name}".`, error)
      }
      return nothing
    }
  }
}

function detect(detector: ObjectDetector, image: ImageBitmap): Found[] {
  return detector.detect(image).detections.flatMap(({ boundingBox: b, categories: [c] }): Found[] => {
    if (!b || !c) return []
    const [x, y] = [Math.max(0, b.originX / image.width), Math.max(0, b.originY / image.height)]
    const box = { x, y, w: Math.min(1, (b.originX + b.width) / image.width) - x, h: Math.min(1, (b.originY + b.height) / image.height) - y }
    // What fills the whole view is the scene, and there is nothing to follow about it.
    return box.w * box.h > 0.85 || box.w <= 0 || box.h <= 0 ? [] : [{ box, score: c.score, label: c.categoryName, by: 'model' }]
  })
}

function trace(segmenter: InteractiveSegmenter, image: ImageBitmap, at: Point) {
  const result = segmenter.segment(image, { keypoint: at })
  const seen = result.confidenceMasks?.[0]
  const mask: Mask | null = seen ? { data: seen.getAsFloat32Array().slice(), w: seen.width, h: seen.height } : null
  result.close()
  const outline = mask && traceOutline(mask, at)
  return outline ? { outline, doubt: doubtOf(mask, outline) } : null
}

const small = new OffscreenCanvas(SMALL, 180)
const pen = small.getContext('2d', { willReadFrequently: true })!
function shrunk(image: ImageBitmap) {
  const h = Math.round((SMALL * image.height) / image.width)
  if (small.height !== h) small.height = h
  pen.drawImage(image, 0, 0, SMALL, h)
  return { rgba: pen.getImageData(0, 0, SMALL, h).data, w: SMALL, h }
}

const close = new OffscreenCanvas(96, 96)
const loupe = close.getContext('2d', { willReadFrequently: true })!
/** Large, whole and sharp makes a good picture of something. */
function clarityOf(image: ImageBitmap, { x, y, w, h }: Tracked['box'], sure: number) {
  const px = [x * image.width, y * image.height, w * image.width, h * image.height] as const
  const k = 96 / Math.max(px[2], px[3], 1)
  const [cw, ch] = [Math.max(8, Math.round(px[2] * k)), Math.max(8, Math.round(px[3] * k))]
  loupe.drawImage(image, ...px, 0, 0, cw, ch)
  const crisp = Math.min(1, sharpness(loupe.getImageData(0, 0, cw, ch).data, cw, ch) / 0.12)
  const whole = x > 0.01 && y > 0.01 && x + w < 0.99 && y + h < 0.99 ? 1 : 0.55
  return Math.min(1, Math.sqrt(w * h) / 0.4) ** 0.5 * whole * (0.35 + 0.65 * crisp) * (0.5 + 0.5 * sure)
}

/** An imported film, studied frame by frame in the order it is sent, beside whatever is being watched. */
const nothing = (job: number) => ({
  job, tracker: new Tracker(), at: 0, colour: null as Float32Array | null, places: null as Float32Array | null,
  /** The last two frames, with how far the camera has come since the one before each. */
  before: [] as { pyramid: Pyramid; dx: number; dy: number }[],
})
let film = nothing(-1)

/** Something moving that the detector has no word for. Compared at quarter size, because frames are far apart. */
function movers(pyramid: Pyramid): Found[] {
  const [older, newer] = film.before
  if (!older || !newer) return []
  // The camera's last step is not known yet, so this only works while it is almost still.
  if (Math.hypot(newer.dx, newer.dy) > 2) return []
  return movingThings(pyramid[1], [{ grey: newer.pyramid[1], since: { dx: 0, dy: 0 } }, { grey: older.pyramid[1], since: { dx: newer.dx / 2, dy: newer.dy / 2 } }])
    .filter((b) => b.w * b.h > 0.006 * pyramid[1].w * pyramid[1].h)
    .map((b): Found => ({ box: { x: b.x * 2, y: b.y * 2, w: b.w * 2, h: b.h * 2 }, score: 0.3, label: null, by: 'motion' }))
}

function sample({ job, seconds, image, seed }: Extract<Ask, { t: 'sample' }>) {
  const start = performance.now()
  if (film.job !== job) film = nothing(job)
  const { rgba, w, h } = shrunk(image)
  // A film can be studied backwards, but time as the tracker sees it always goes on.
  const cut = changed(rgba)
  if (cut) {
    film.tracker.reset()
    film.before = []
  }
  const pyramid = pyramidOf(greyOf(rgba, w, h))
  film.at += cut ? 2000 : Math.max(1, Math.round(Math.abs(seconds - last) * 1000))
  last = seconds
  const found = (engines.detect?.(image) ?? []).map((f) => ({ ...f, box: { x: f.box.x * w, y: f.box.y * h, w: f.box.w * w, h: f.box.h * h } }))
  const extra = movers(pyramid).filter((m) => !found.some((f) => iou(f.box, m.box) > 0.4))
  let tracks = film.tracker.update({ t: film.at, pyramid, rgba }, [...found, ...extra])
  film.before = [...film.before.slice(-1), { pyramid, dx: film.tracker.camera?.dx ?? 0, dy: film.tracker.camera?.dy ?? 0 }]
  let seeded: number | null | undefined
  if (seed) {
    seeded = film.tracker.seed(seed)
    film.tracker.followed = seeded
    tracks = film.tracker.seen(film.at)
  }
  const mine = tracks.find((t) => t.id === film.tracker.followed)
  if (mine && !seed && engines.trace && mine.sight !== 'lost') {
    const seen = engines.trace(image, { x: mine.box.x + mine.box.w / 2, y: mine.box.y + mine.box.h / 2 })
    if (seen && seen.doubt < 0.17 && film.tracker.resembles(mine.id, seen.outline.box) > 0.7) {
      film.tracker.refine(mine.id, seen.outline.box)
      tracks = film.tracker.seen(film.at)
    }
  }
  const out: Sampled[] = tracks.filter((t) => t.lastSeen === film.at).map((t) => ({ id: t.id, box: t.box, label: t.label, pace: t.pace, clarity: clarityOf(image, t.box, t.confidence),
    colours: coloursIn(rgba, w, h, { x: t.box.x * w, y: t.box.y * h, w: t.box.w * w, h: t.box.h * h }) }))
  tell({ t: 'sampled', job, seconds, found: out, seeded, cut, stirs: extra.length > 0, spent: performance.now() - start })
}
let last = 0

/** Whether this frame belongs to another shot than the one before. */
function changed(rgba: Uint8ClampedArray) {
  const now = new Float32Array(64)
  for (let i = 0; i < rgba.length; i += 28) now[(rgba[i] >> 6) * 16 + (rgba[i + 1] >> 6) * 4 + (rgba[i + 2] >> 6)] += 28 / rgba.length
  // Brightness in 16 by 9 places, because something large that comes in changes the colours but only some of the places.
  const [w, h] = [small.width, small.height]
  const places = Float32Array.from({ length: 144 }, (_, i) => {
    const at = (Math.floor(((Math.floor(i / 16) + 0.5) * h) / 9) * w + Math.floor((((i % 16) + 0.5) * w) / 16)) * 4
    return (rgba[at] + rgba[at + 1] + rgba[at + 2]) / 3
  })
  const { colour, places: were } = film
  Object.assign(film, { colour: now, places })
  if (!colour || !were) return false
  const moved = places.filter((v, i) => Math.abs(v - were[i]) > 22).length / 144
  return moved > 0.5 && now.reduce((sum, v, i) => sum + Math.abs(v - colour[i]), 0) > 0.5
}

let run = 0
onmessage = ({ data }: MessageEvent<Ask>) => {
  switch (data.t) {
    case 'start':
      return void start(data.base).catch((error) => console.warn('Following could not start.', error)).then(() => tell({ t: 'ready', detects: !!engines.detect, traces: !!engines.trace }))
    case 'budget': return void (perception.budget = data.budget)
    case 'reset': return perception.reset()
    case 'release': return perception.release()
    case 'wish': return data.run === run ? perception.wish(data.wish, data.number) : undefined
    case 'sample': {
      sample(data)
      return data.image.close()
    }
    case 'frame': {
      if (data.run !== run) perception.reset()
      run = data.run
      perception.idle = data.idle
      const seen = perception.see({ t: data.at, picture: data.image, ...shrunk(data.image), gaze: data.gaze })
      const mine = seen.cost.trace ? seen.tracks.find((t) => t.id === seen.followed && t.sight !== 'hidden' && t.sight !== 'lost') : null
      const clarity = mine ? clarityOf(data.image, mine.box, mine.confidence) : null
      data.image.close()
      return tell({ t: 'seen', run, at: data.at, clarity, ...seen })
    }
  }
}

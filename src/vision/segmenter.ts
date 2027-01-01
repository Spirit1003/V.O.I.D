import type { InteractiveSegmenter } from '@mediapipe/tasks-vision'
import type { Point } from '../world/mapping.ts'
import type { Mask } from './outline.ts'
import { local } from '../place.ts'

/** Plenty for a clean edge, and it keeps the copy to the GPU small. */
const INPUT = 768

let engine: Promise<InteractiveSegmenter | null> | null = null

/**
 * MediaPipe's point-prompted segmenter, running locally. The first run compiles
 * shaders and takes over a second, so it is done once up front on a blank image.
 * Resolves to null when neither GPU nor CPU works, and the app then uses a plain region.
 */
export function loadSegmenter() {
  engine ??= (async () => {
    const { FilesetResolver, InteractiveSegmenter } = await import('@mediapipe/tasks-vision')
    const files = await FilesetResolver.forVisionTasks(local('mediapipe'))
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        const made = await InteractiveSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetPath: local('magic_touch.tflite'), delegate },
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        })
        const blank = document.createElement('canvas')
        blank.width = blank.height = 64
        blank.getContext('2d')!.fillRect(0, 0, 64, 64)
        run(made, blank, { x: 0.5, y: 0.5 })
        return made
      } catch (error) {
        console.warn(`Segmentation is not available on the ${delegate}.`, error)
      }
    }
    return null
  })().catch((error) => {
    console.warn('Segmentation could not start.', error)
    return null
  })
  return engine
}

let ready: InteractiveSegmenter | null = null
loadSegmenterWhenIdle()

function loadSegmenterWhenIdle() {
  if (typeof window === 'undefined') return
  setTimeout(async () => {
    ready = await loadSegmenter()
    // Lets the browser tests, and anyone debugging, see whether real segmentation is running.
    document.documentElement.dataset.segmenter = ready ? 'ready' : 'unavailable'
  }, 50)
}

export const canSegment = () => !!ready

/** For a page that has to cut something out at once. */
export async function prepareSegmenter() {
  ready = await loadSegmenter()
}

/**
 * A closer look at the area around the gaze, laid back into a mask of the whole frame.
 * It finds parts and small things that get lost in the full picture.
 */
export function segmentNear(frame: HTMLCanvasElement, at: Point, share: number): Mask | null {
  const [w, h] = [Math.round(frame.width * share), Math.round(frame.height * share)]
  const x = Math.round(Math.min(frame.width - w, Math.max(0, at.x * frame.width - w / 2)))
  const y = Math.round(Math.min(frame.height - h, Math.max(0, at.y * frame.height - h / 2)))
  const close = document.createElement('canvas')
  close.width = w
  close.height = h
  close.getContext('2d')!.drawImage(frame, -x, -y)
  const part = segment(close, { x: (at.x * frame.width - x) / w, y: (at.y * frame.height - y) / h })
  if (!part) return null
  const out: Mask = { w: Math.round(part.w / share), h: Math.round(part.h / share), data: new Float32Array() }
  out.data = new Float32Array(out.w * out.h)
  const [left, top] = [Math.min(out.w - part.w, Math.round((x / frame.width) * out.w)), Math.min(out.h - part.h, Math.round((y / frame.height) * out.h))]
  for (let row = 0; row < part.h; row++) out.data.set(part.data.subarray(row * part.w, (row + 1) * part.w), (top + row) * out.w + left)
  return out
}

/** Synchronous, about 30 ms on an integrated GPU. Null when the model is unavailable or fails. */
export function segment(frame: HTMLCanvasElement, at: Point): Mask | null {
  if (!ready) return null
  const k = Math.min(1, INPUT / Math.max(frame.width, frame.height))
  const input = document.createElement('canvas')
  input.width = Math.round(frame.width * k)
  input.height = Math.round(frame.height * k)
  input.getContext('2d')!.drawImage(frame, 0, 0, input.width, input.height)
  try {
    return run(ready, input, at)
  } catch (error) {
    console.warn('Segmentation failed.', error)
    return null
  }
}

function run(engine: InteractiveSegmenter, image: HTMLCanvasElement, at: Point): Mask | null {
  const result = engine.segment(image, { keypoint: at })
  const mask = result.confidenceMasks?.[0]
  const out = mask ? { data: mask.getAsFloat32Array().slice(), w: mask.width, h: mask.height } : null
  result.close()
  return out
}

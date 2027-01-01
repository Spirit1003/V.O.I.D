import type { Imported } from '../world/feed.ts'
import { Film } from './film.ts'

/** What can be opened. All of it stays on this computer, so the limits are only about memory and patience. */
export const LIMITS = {
  imageBytes: 60e6,
  /** Width times height. Beyond this a browser can run out of memory while unpacking. */
  pixels: 120e6,
  /** Longer sides are made smaller. More would not make anything easier to recognise. */
  side: 2560,
  videoBytes: 2e9,
  minutes: 60,
  /** Files at once. */
  files: 24,
}

/** Says what is wrong with a file, and what to do about it. */
export class FileProblem extends Error {}

export type Sniffed = { kind: 'image' | 'video' } | { problem: string }

const text = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))

/** What a file really is, from its first bytes. Its name and the type it claims can say anything. */
export function sniff(b: Uint8Array): Sniffed {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image' }
  if (b[0] === 0x89 && text(b, 1, 4) === 'PNG') return { kind: 'image' }
  if (text(b, 0, 4) === 'GIF8' || text(b, 0, 2) === 'BM' && b.length > 25) return { kind: 'image' }
  if (text(b, 0, 4) === 'RIFF') return text(b, 8, 12) === 'WEBP' ? { kind: 'image' } : { problem: text(b, 8, 12) === 'AVI ' ? 'AVI films do not play in a browser. Save it as MP4 and try again.' : 'This is not a picture or a film.' }
  if (text(b, 4, 8) === 'ftyp') {
    const brand = text(b, 8, 12)
    if (/^(avif|avis)$/.test(brand)) return { kind: 'image' }
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return { problem: 'Browsers cannot read HEIC photos yet. Export it as JPEG and try again.' }
    if (/^(M4A |M4B )$/.test(brand)) return { problem: 'This file only has sound.' }
    return { kind: 'video' }
  }
  // Older films from a camera start without a type, directly with their contents.
  if (/^(moov|mdat|wide|free)$/.test(text(b, 4, 8))) return { kind: 'video' }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'video' }
  if (text(b, 0, 4) === 'OggS') return { kind: 'video' }
  if (/^\s*(<\?xml|<svg|<!DOCTYPE)/i.test(text(b, 0, Math.min(b.length, 64)))) return { problem: 'Drawings such as SVG are not supported. Export it as PNG and try again.' }
  if (text(b, 0, 4) === '%PDF') return { problem: 'This is a PDF. Save the page as a picture and try again.' }
  return { problem: b.length < 12 ? 'This file is empty or damaged.' : 'This is not a picture or a film that a browser can read.' }
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`

/** Checks a file and opens it. Nothing is uploaded, and only the parts that are needed are read. */
export async function openFile(file: File): Promise<Imported> {
  const found = sniff(new Uint8Array(await file.slice(0, 64).arrayBuffer().catch(() => { throw new FileProblem('The file could not be read. Is it still there?') })))
  if ('problem' in found) throw new FileProblem(found.problem)
  const most = found.kind === 'image' ? LIMITS.imageBytes : LIMITS.videoBytes
  if (file.size > most) throw new FileProblem(`It is ${megabytes(file.size)}, and the limit is ${megabytes(most)}. Try a smaller version.`)
  return found.kind === 'image' ? openImage(file) : openVideo(file)
}

let count = 0

async function openImage(file: File): Promise<Imported> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise((ok, no) => {
      image.onload = ok
      image.onerror = no
      image.src = url
    }).catch(() => { throw new FileProblem('The picture is damaged, or of a kind this browser does not know.') })
    const { naturalWidth: w, naturalHeight: h } = image
    if (!w || !h) throw new FileProblem('The picture has no size, so there is nothing to see.')
    if (w * h > LIMITS.pixels) throw new FileProblem(`It has ${Math.round((w * h) / 1e6)} million pixels, and the limit is ${LIMITS.pixels / 1e6}. Try a smaller version.`)
    const k = Math.min(1, LIMITS.side / Math.max(w, h))
    const element = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) })
    const g = element.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    g.drawImage(image, 0, 0, element.width, element.height)
    return { id: `image-${++count}`, kind: 'image', element, name: file.name, backdrop: backdropOf(element, element.width, element.height), stop: () => {} }
  } finally {
    // The pixels are in the canvas now, so the file is no longer needed.
    URL.revokeObjectURL(url)
  }
}

/** A film that does not start within this time will not start at all. */
const PATIENCE = 15_000

async function openVideo(file: File): Promise<Imported> {
  const url = URL.createObjectURL(file)
  const element = document.createElement('video')
  try {
    Object.assign(element, { muted: true, playsInline: true, preload: 'auto', src: url })
    await until(element, 'loadeddata')
    if (!element.videoWidth) throw new FileProblem('This file only has sound, or its picture is in a format this browser does not know. MP4 with H.264 works everywhere.')
    // Recordings made in a browser do not know how long they are until their end has been seen.
    if (!Number.isFinite(element.duration)) {
      element.currentTime = 1e7
      await until(element, 'seeked')
      element.currentTime = 0
      await until(element, 'seeked')
    }
    if (!Number.isFinite(element.duration) || element.duration <= 0) throw new FileProblem('The film does not say how long it is, so it cannot be explored.')
    if (element.duration > LIMITS.minutes * 60) throw new FileProblem(`It lasts ${Math.round(element.duration / 60)} minutes, and the limit is ${LIMITS.minutes}. Cut out the part you want to explore.`)
    const id = `video-${++count}`
    return { id, kind: 'video', element, name: file.name, backdrop: backdropOf(element, element.videoWidth, element.videoHeight), film: new Film(id, url, element), stop: () => element.pause() }
  } catch (error) {
    closeVideo(element, url)
    throw error
  }
}

function until(video: HTMLVideoElement, event: 'loadeddata' | 'seeked') {
  return new Promise<void>((ok, no) => {
    const stop = new AbortController()
    const end = (run: () => void) => {
      stop.abort()
      clearTimeout(timer)
      run()
    }
    const refuse = (why: string) => end(() => no(new FileProblem(why)))
    const timer = setTimeout(() => refuse('The film took too long to open. Try a shorter or smaller one.'), PATIENCE)
    video.addEventListener(event, () => end(ok), { signal: stop.signal })
    video.addEventListener('error', () => refuse(video.error?.code === NOT_SUPPORTED
      ? 'This browser cannot play this film. MP4 with H.264 works everywhere.' : 'The film is damaged, so it cannot be played.'), { signal: stop.signal })
  })
}
/** From the browser's own MediaError. */
const NOT_SUPPORTED = 4

/** Gives back the decoder and the memory. A video element otherwise keeps both for as long as it likes. */
export function closeVideo(element: HTMLVideoElement, url: string) {
  element.pause()
  element.removeAttribute('src')
  element.load()
  URL.revokeObjectURL(url)
}

/** Drawn once and small, so that nothing has to be blurred for each frame. */
function backdropOf(picture: CanvasImageSource, w: number, h: number) {
  const out = Object.assign(document.createElement('canvas'), { width: 64, height: 36 })
  const g = out.getContext('2d')!
  const k = Math.max(64 / w, 36 / h) * 1.2
  g.filter = 'blur(4px) saturate(.75) brightness(.42)'
  g.drawImage(picture, (64 - w * k) / 2, (36 - h * k) / 2, w * k, h * k)
  return out
}

/** For good, when it is taken out of the list or the page closes. */
export function discard(feed: Imported) {
  feed.stop()
  if (feed.kind === 'video') feed.film.close()
  else feed.element.width = feed.element.height = 0
}

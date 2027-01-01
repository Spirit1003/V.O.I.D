import type { Rect } from '../world/mapping.ts'
import { type Evidence, varied } from '../vision/evidence.ts'
import { iou } from '../vision/tracking/tracker.ts'
import type { Sampling, Watcher } from '../vision/tracking/watcher.ts'
import { BUDGETS } from '../vision/tracking/policy.ts'
import { bestOf, boxAt, joined, type Moment, strideFor, type Thread, worthy } from './threads.ts'
import { closeVideo } from './import.ts'

/** Only as much is studied at once. The rest follows when somebody goes there. */
const CHUNK = 75
/** Without being asked, no more than this is studied. */
const UNASKED = 240
/** A frame wide enough for the detector and to look at small. */
const WIDTH = 640
/** How far something the detector does not know is followed in each direction. */
const TRACE_SPAN = 14

/**
 * An imported film as something that can be explored: which objects are in it, when, and when they are clearest.
 * It is studied on a second copy of the video, so that nothing the viewer watches ever jumps.
 */
export class Film {
  readonly id: string
  readonly duration: number
  #url: string
  #shown: HTMLVideoElement
  #lab: HTMLVideoElement | null = null
  #threads: Thread[] = []
  /** Where the parts begin that were studied. */
  #studied: number[] = []
  #listeners = new Set<() => void>()
  #raw = new Map<number, Thread>()
  #closed = false
  #giveUp: (() => void) | null = null
  #studying = false
  #watcher: Watcher | null = null
  /** Whoever uses the second copy waits for the one before, because it can only be at one place. */
  #queue: Promise<unknown> = Promise.resolve()
  /** Studying waits while this is true, because somebody is choosing something. */
  hold = false

  constructor(id: string, url: string, shown: HTMLVideoElement) {
    this.id = id
    this.#url = url
    this.#shown = shown
    this.duration = shown.duration
  }

  get threads(): readonly Thread[] { return this.#threads }
  /** Nothing is left to be studied without being asked. */
  get done() { return !this.#nextPart() }
  subscribe = (run: () => void) => {
    this.#listeners.add(run)
    return () => { this.#listeners.delete(run) }
  }

  close() {
    this.#closed = true
    // Otherwise a jump under way would hold on to all of it until its time is up.
    this.#giveUp?.()
    if (this.#lab) {
      this.#lab.removeAttribute('src')
      this.#lab.load()
      this.#lab = null
    }
    closeVideo(this.#shown, this.#url)
    this.#listeners.clear()
    this.#raw.clear()
  }

  /** Nobody is watching this film now, so it stops working on it. */
  rest() { this.#watcher = null }

  /** Studies the film from where the viewer is. Can be called at any time. */
  async study(watcher: Watcher) {
    this.#watcher = watcher
    if (this.#studying || this.#closed) return
    this.#studying = true
    try {
      for (let part = this.#nextPart(); part && this.#watcher && !this.#closed; part = this.#nextPart()) await this.#studyPart(part)
    } finally {
      this.#studying = false
    }
  }

  /** The part around the viewer first, then on from there, until enough is known. */
  #nextPart(): [number, number] | null {
    const parts = Array.from({ length: Math.ceil(this.duration / CHUNK) }, (_, i): [number, number] => [i * CHUNK, Math.min(this.duration, (i + 1) * CHUNK)])
      .filter(([a, b]) => b - a > 0.2)
    const done = (p: [number, number]) => this.#studied.includes(p[0])
    const here = parts.findIndex(([a, b]) => this.#shown.currentTime >= a && this.#shown.currentTime < b)
    if (parts[here] && !done(parts[here])) return parts[here]
    if (this.#studied.length * CHUNK >= UNASKED) return null
    return [...parts.slice(Math.max(0, here)), ...parts].find((p) => !done(p)) ?? null
  }

  /** Runs one job at a time on the second copy of the video. */
  #alone<T>(job: (lab: HTMLVideoElement) => Promise<T>): Promise<T | null> {
    const run = this.#queue.then(async () => {
      if (this.#closed) return null
      if (!this.#lab) {
        const lab = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: this.#url })
        await new Promise((ok, no) => { lab.onloadeddata = ok; lab.onerror = no })
        this.#lab = lab
      }
      return job(this.#lab)
    }).catch((error) => {
      if (!this.#closed) console.warn('A frame of the film could not be read.', error)
      return null
    })
    this.#queue = run
    return run
  }

  async #go(lab: HTMLVideoElement, seconds: number) {
    const to = Math.min(this.duration - 0.03, Math.max(0, seconds))
    if (Math.abs(lab.currentTime - to) < 0.001 && !lab.seeking) return
    await new Promise<void>((ok, no) => {
      const end = (run: () => void) => {
        clearTimeout(timer)
        lab.onseeked = lab.onerror = this.#giveUp = null
        run()
      }
      const timer = setTimeout(() => end(() => no(new Error('Seeking took too long.'))), 6000)
      lab.onseeked = () => end(ok)
      lab.onerror = () => end(() => no(lab.error))
      this.#giveUp = () => end(() => no(new Error('The film was closed.')))
      lab.currentTime = to
    })
  }

  async #studyPart([from, to]: [number, number]) {
    const watcher = this.#watcher!
    const job = ++jobs
    const { samples } = BUDGETS[watcher.meter.effort]
    let frames = samples
    for (let at = from; at < to - 0.02 && this.#watcher && !this.#closed; ) {
      // The film being watched and the thing being looked at always come first.
      while ((this.hold || document.hidden || this.#disturbs) && this.#watcher && !this.#closed) await wait(200)
      const seen = await this.#sample(watcher, job, at)
      if (!this.#watcher || this.#closed) return
      if (seen) {
        for (const f of seen.found) this.#note(job * 1e6 + f.id, f.label, { seconds: at, box: f.box, clarity: f.clarity, colours: f.colours, pace: f.pace })
      }
      // What moves but is not known yet needs frames close together, or it never will be.
      const pace = Math.max(seen?.stirs ? 1.5 : 0, ...(seen?.found ?? []).map((f) => f.pace))
      at += strideFor({ left: to - at, frames: --frames, pace })
      this.#gather()
    }
    this.#studied.push(from)
    this.#gather()
  }

  #sample(watcher: Watcher, job: number, seconds: number, seed?: Rect): Promise<Sampling | null> {
    return this.#alone(async (lab) => {
      await this.#go(lab, seconds)
      const { videoWidth: w, videoHeight: h } = lab
      const width = Math.min(WIDTH, w)
      const image = await createImageBitmap(lab, { resizeWidth: width, resizeHeight: Math.round((width * h) / w), resizeQuality: 'low' })
      return watcher.sample(job, seconds, image, seed)
    })
  }
  /**
   * Work on the second copy waits while the film plays. In a film with few complete pictures every jump unpacks
   * hundreds of others, and the film being watched would wait for its own.
   */
  get #disturbs() { return !this.#shown.paused }

  #note(key: number, label: string | null, moment: Moment) {
    const thread = this.#raw.get(key) ?? { id: key, label, moments: [], parts: [key] }
    thread.moments.push(moment)
    thread.label ??= label
    this.#raw.set(key, thread)
  }

  #gather() {
    if (this.#closed) return
    const threads = joined([...this.#raw.values()].filter((t) => t.moments.length > 1))
    const best = worthy(threads, 5)
    this.#threads = [...best, ...threads.filter((t) => t.parts.some((p) => this.#keep.has(p)) && !best.includes(t))]
    this.#listeners.forEach((run) => run())
  }
  /** Chosen by the viewer, so they are kept however short they are. */
  #keep = new Set<number>()

  /** Which object is at a place at a moment. */
  threadAt(seconds: number, box: Rect): Thread | null {
    const near = this.#threads.map((thread) => {
      const there = boxAt(thread, seconds)
      return { thread, shared: there ? iou(there, box) : 0 }
    }).sort((a, b) => b.shared - a.shared)[0]
    return near && near.shared > 0.4 ? near.thread : null
  }
  thread = (id: number) => this.#threads.find((t) => t.parts.includes(id)) ?? null

  /** Follows something nobody detected, forwards and backwards from one moment, so that it is known again elsewhere in the film. */
  async trace(watcher: Watcher, seconds: number, box: Rect): Promise<Thread | null> {
    const moments: Moment[] = []
    let first = 0
    const publish = () => {
      if (moments.length < 3) return
      this.#raw.set(first, { id: first, label: null, parts: [first], moments: [...moments].sort((a, b) => a.seconds - b.seconds) })
      this.#keep.add(first)
      this.#gather()
    }
    for (const way of [1, -1]) {
      const job = ++jobs
      let id: number | null = null
      let missed = 0
      for (let at = seconds, n = 0; at >= 0 && at < this.duration && Math.abs(at - seconds) < TRACE_SPAN && missed < 6; at += way * 0.2, n++) {
        // What was found so far is of use already, because the viewer may come back to it before the rest is done.
        if (this.#disturbs) publish()
        while (this.#disturbs && !this.#closed) await wait(200)
        const seen: Sampling | null = await this.#sample(watcher, job, at, n ? undefined : box)
        if (this.#closed || !seen || (n && seen.cut)) break
        if (!n) id = seen.seeded ?? null
        if (!n && way === 1 && id !== null) first = job * 1e6 + id
        const mine = seen.found.find((f) => f.id === id)
        if (!mine) { missed++; continue }
        missed = 0
        if (n || way === 1) moments.push({ seconds: at, box: mine.box, clarity: mine.clarity, colours: mine.colours, pace: mine.pace })
      }
    }
    if (moments.length < 3) return null
    publish()
    return this.thread(first)
  }

  /** Other moments that show another side of the same object, cut out of the film at full size. */
  async views(thread: Thread, near: number, most: number, width = 512): Promise<Evidence[]> {
    const now = thread.moments.reduce((a, b) => (Math.abs(b.seconds - near) < Math.abs(a.seconds - near) ? b : a))
    // The one in hand counts as chosen, however poor it is, so that the others add to it.
    const chosen = varied([{ ...now, clarity: Math.max(now.clarity, bestOf(thread).clarity) }, ...thread.moments.filter((m) => m !== now)], most + 1).slice(1)
    const out: Evidence[] = []
    for (const { seconds, box } of chosen) {
      const image = await this.#alone(async (lab) => {
        await this.#go(lab, seconds)
        return cutOut(lab, box, width, 0.12, 0.82)
      })
      if (image) out.push({ image, seconds })
    }
    return out
  }
}

let jobs = 0
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A piece of a frame, as a data address. */
export function cutOut(frame: CanvasImageSource & { videoWidth?: number; width?: number }, box: Rect, longest: number, margin: number, quality: number): string {
  const [fw, fh] = frame instanceof HTMLVideoElement ? [frame.videoWidth, frame.videoHeight] : [(frame as HTMLCanvasElement).width, (frame as HTMLCanvasElement).height]
  const pad = margin * Math.max(box.w * fw, box.h * fh)
  const x = Math.max(0, box.x * fw - pad)
  const y = Math.max(0, box.y * fh - pad)
  const w = Math.max(2, Math.min(fw, (box.x + box.w) * fw + pad) - x)
  const h = Math.max(2, Math.min(fh, (box.y + box.h) * fh + pad) - y)
  const k = Math.min(1, longest / Math.max(w, h))
  const out = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) })
  out.getContext('2d')!.drawImage(frame, x, y, w, h, 0, 0, out.width, out.height)
  return out.toDataURL('image/jpeg', quality)
}


import { type Feed, feedSize, moves, type Moving } from '../../world/feed.ts'
import type { Point, Rect } from '../../world/mapping.ts'
import type { Ask, Tell } from './messages.ts'
import { Meter } from './meter.ts'
import type { Seen, Wish } from './perception.ts'
import { BUDGETS, type Effort, Governor } from './policy.ts'
import type { Tracked } from './tracker.ts'
import { home } from '../../place.ts'

/** How far ahead of the last result a position may be guessed. Further, and a turn would be drawn wrong. */
const AHEAD = 120

export type Sampling = Extract<Tell, { t: 'sampled' }>

/** Sends frames to the worker, and always knows where everything is right now. One frame is under way at a time. */
export class Watcher {
  meter = new Meter()
  /** Null until the worker has started. It works without a detector, and then only what moves is noticed. */
  ready: { detects: boolean; traces: boolean } | null = null
  /** Nobody is choosing anything, so following can take it easy. */
  idle = false
  gaze: Point | null = null
  /** Null lets the computer's own speed decide. */
  wanted: Effort | null = null
  edge: Point[] | null = null
  heart: Point = { x: 0.5, y: 0.5 }
  /** The newest judgement of how good a picture of it would be, until somebody takes it. */
  clarity: number | null = null
  followed: number | null = null
  under = 0
  #tracks: Tracked[] = []
  #at = 0
  #worker: Worker | null = null
  #feed: Feed | null = null
  #run = 0
  #busy = false
  #sentAt = 0
  #presented = 0
  #pumps = 0
  #wishes = new Map<number, (id: number | null) => void>()
  #wishNumber = 0
  #samples = new Map<number, (s: Sampling | null) => void>()
  #governor = new Governor()
  #worked = 0
  #judged = 0

  #tell = () => {}
  #started = new Promise<void>((done) => { this.#tell = done })

  /** Resolves once the models are loaded, or cannot be. Compiling them blocks the graphics chip for about a second, and a film playing meanwhile would freeze. */
  prepare(): Promise<void> {
    this.#start()
    return this.#started
  }

  /** Starts with the first source that moves, so that photographs and the demo cost nothing. */
  #start() {
    if (this.#worker) return this.#worker
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<Tell>) => this.#hear(e.data)
    worker.onerror = (e) => {
      console.warn('Following is not available.', e.message)
      this.#busy = false
      this.#tell()
      this.#wishes.forEach((done) => done(null))
      this.#wishes.clear()
      this.#samples.forEach((done) => done(null))
      this.#samples.clear()
    }
    this.#worker = worker
    this.#ask({ t: 'start', base: home() })
    return worker
  }
  #ask = (message: Ask, transfer: Transferable[] = []) => this.#worker?.postMessage(message, transfer)

  /** Another source, or the same one at another moment. Everything still under way is for the old one, and is dropped. */
  watch(feed: Feed | null) {
    const changed = feed !== this.#feed
    this.#feed = feed
    this.#run++
    this.#forget()
    if (!feed || !moves(feed)) return this.#ask({ t: 'reset' })
    this.#start()
    if (changed) this.#pump(feed)
    else this.#ask({ t: 'reset' })
  }

  #forget() {
    this.#tracks = []
    this.edge = null
    this.followed = null
    this.under = 0
    this.clarity = null
    this.#wishes.forEach((done) => done(null))
    this.#wishes.clear()
  }

  #pump(feed: Moving) {
    const { element } = feed
    const mine = ++this.#pumps
    const next = (now: number, frame: { presentedFrames: number }) => {
      if (mine !== this.#pumps || this.#feed !== feed) return
      element.requestVideoFrameCallback(next)
      if (this.#presented) this.meter.count('framesShown', Math.max(0, frame.presentedFrames - this.#presented))
      this.#presented = frame.presentedFrames
      const budget = BUDGETS[this.meter.effort]
      if (this.#busy || now - this.#sentAt < budget.frameEvery * (this.idle ? 5 : 1) - 4) return
      void this.#send(feed, performance.now(), budget.width)
    }
    this.#presented = 0
    element.requestVideoFrameCallback(next)
  }

  async #send(feed: Moving, at: number, width: number) {
    this.#busy = true
    this.#sentAt = at
    const run = this.#run
    const { w, h } = feedSize(feed)
    try {
      const image = await createImageBitmap(feed.element, { resizeWidth: width, resizeHeight: Math.round((width * h) / w), resizeQuality: 'low' })
      this.meter.add('grab', performance.now() - at)
      if (run !== this.#run) {
        image.close()
        this.#busy = false
        return
      }
      this.#ask({ t: 'frame', run, at, image, gaze: this.gaze, idle: this.idle }, [image])
    } catch {
      // The source ended between the event and the copy.
      this.#busy = false
    }
  }

  #hear(message: Tell) {
    if (message.t === 'ready') {
      this.ready = message
      this.#tell()
      document.documentElement.dataset.watcher = message.detects ? 'ready' : 'motion only'
      return
    }
    if (message.t === 'sampled') {
      this.meter.add('sample', message.spent)
      this.#samples.get(message.job)?.(message)
      this.#samples.delete(message.job)
      return
    }
    this.#busy = false
    this.#measure(message)
    if (message.answer) {
      this.#wishes.get(message.answer.wish)?.(message.run === this.#run ? message.answer.id : null)
      this.#wishes.delete(message.answer.wish)
    }
    if (message.run !== this.#run) return
    this.#tracks = message.tracks
    this.#at = message.at
    this.edge = message.edge
    this.heart = message.heart
    if (message.clarity !== null) this.clarity = message.clarity
    this.followed = message.followed
    this.under = message.under
  }

  #measure({ cost, at }: { cost: Seen['cost']; at: number }) {
    const now = performance.now()
    const { meter } = this
    meter.count('framesFollowed')
    meter.add('follow', cost.follow)
    if (cost.detect) meter.add('detect', cost.detect)
    if (cost.trace) meter.add('trace', cost.trace)
    meter.add('delay', now - at)
    this.#worked += cost.follow + cost.detect + cost.trace
    if (now - this.#judged < 1000) return
    const load = this.#worked / (now - this.#judged)
    // The first second also holds the start of the models.
    if (this.#judged) {
      meter.add('load', load * 100)
      const effort = this.wanted ?? this.#governor.update(load, now)
      if (effort !== meter.effort) {
        meter.effort = effort
        this.#ask({ t: 'budget', budget: BUDGETS[effort] })
      }
    }
    this.#judged = now
    this.#worked = 0
  }

  /** Where everything is at this moment: the last result, carried on for the time it took to arrive. */
  now(time: number): Tracked[] {
    const feed = this.#feed
    if (!feed || !moves(feed)) return []
    const ahead = feed.element.paused ? 0 : Math.min(AHEAD, Math.max(0, time - this.#at)) / 1000
    return this.#tracks.map((t) => {
      const go = t.sight === 'lost' ? 0 : ahead
      return { ...t, box: { ...t.box, x: t.box.x + t.velocity.x * go, y: t.box.y + t.velocity.y * go } }
    })
  }

  /** Asks to keep following a track, or whatever is at a point. Answers with the track that is followed from now on. */
  follow(wish: Wish): Promise<number | null> {
    if (!this.#worker) return Promise.resolve(null)
    const number = ++this.#wishNumber
    // Only the last wish counts.
    this.#wishes.forEach((done) => done(null))
    this.#wishes.clear()
    return new Promise((done) => {
      this.#wishes.set(number, done)
      this.#ask({ t: 'wish', run: this.#run, number, wish })
    })
  }
  release() {
    this.followed = null
    this.clarity = null
    this.edge = null
    this.#ask({ t: 'release' })
  }

  /** Studies one frame of a film. Null when it could not be done. */
  sample(job: number, seconds: number, image: ImageBitmap, seed?: Rect): Promise<Sampling | null> {
    this.#start()
    return new Promise((done) => {
      this.#samples.get(job)?.(null)
      this.#samples.set(job, done)
      this.#ask({ t: 'sample', job, seconds, image, seed }, [image])
    })
  }
}

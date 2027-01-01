import { clock } from '../shared/moments.ts'
import type { ErrorCode, Fact, Figure, Identity, View, VoiEvent } from '../shared/types.ts'
import { FIRST_MODE, type ModeId } from '../shared/modes.ts'
import { type Job, trackJob } from './intel/apis.ts'
import { explore, fail, identify } from './intel/client.ts'
import { neighboursOf } from './intel/kin.ts'
import { Memory, type Where } from './memory.ts'
import type { Evidence } from './vision/evidence.ts'
import type { FrameShape } from './vision/outline.ts'
import { blankSubject, frameSubject, liftSubject, pictureSubject, type Subject, thumbnail } from './vision/subject.ts'
import { canvasFrom, type Feed, loadImage, secondsIn } from './world/feed.ts'
import type { Point, Rect } from './world/mapping.ts'

/** How something is picked out of the picture: by its own edge, or with a frame around the gaze. */
export interface Pick { by: 'edge' | FrameShape; /** Height of the frame, as a share of the picture. */ size: number }

export interface Look {
  /** `look`: watching the world. `hold`: time has stopped on something. `known`: its information is open. */
  phase: 'look' | 'hold' | 'known'
  subject: Subject | null
  /** Time goes on, because the object moves and is followed. A frame of it is caught along the way. */
  live: boolean
  /** Which thing this is about, for finding it again. */
  where: Where | null
  /** Seconds into a film at which the picture was taken. */
  seconds: number | null
  /** Known from an earlier look, so nothing was asked. */
  recalled: boolean
  /** The same thing framed, offered because no clear edge was found. */
  offer: Subject | null
  /** Waiting for the viewer to accept or refuse the offer. */
  asking: boolean
  /** Other pictures of it, and the one shown in place of the viewer's own. */
  views: View[]
  figure: Figure | null
  shown: { view: View; subject: Subject } | null
  /** Where the object should fly in from, when it did not come from the world. */
  from: Rect | null
  identity: Identity | null
  facts: Fact[]
  sources: Job[]
  /** The answers were recorded earlier, so nothing was asked just now. */
  recorded: boolean
  error: { code: ErrorCode; message: string } | null
  done: boolean
  /** Milliseconds from the question to the first name, and to the last fact. */
  named: number | null
  finished: number | null
  /** How many subjects deep the viewer has gone. */
  depth: number
}

const NOTHING: Look = { phase: 'look', subject: null, live: false, where: null, seconds: null, recalled: false, offer: null, asking: false, views: [], figure: null, shown: null, from: null, identity: null, facts: [], sources: [], recorded: false, error: null, done: false, named: null, finished: null, depth: 0 }

/** One look, from the first glance to the last fact. Holds no DOM and no layout. */
export class Session {
  /** Only decides what is asked for first. Changing it never asks again. */
  mode: ModeId = FIRST_MODE
  #state = NOTHING
  #listeners = new Set<() => void>()
  #work: AbortController | null = null
  #trail: Look[] = []
  readonly memory = new Memory()
  /** Other frames of the same thing, as soon as they are cut out. */
  #more: Promise<Evidence[]> | null = null
  /** The picture asked for last. Undefined until there is a choice, so that a choice is never overruled. */
  #wanted: View | null | undefined

  get = () => this.#state
  subscribe = (run: () => void) => {
    this.#listeners.add(run)
    return () => this.#listeners.delete(run)
  }
  #set(patch: Partial<Look>) {
    this.#state = { ...this.#state, ...patch }
    this.#listeners.forEach((run) => run())
  }

  /** Stops time and finds the edge of whatever is under the gaze. */
  hold(still: HTMLCanvasElement, at: Point, { by, size }: Pick, seconds: number | null = null) {
    this.#begin()
    const subject = by === 'edge' ? liftSubject(still, at) : frameSubject(still, at, by, size)
    this.#set({ ...NOTHING, phase: 'hold', subject, seconds, offer: subject.doubtful ? frameSubject(still, at, 'circle', size) : null })
  }

  /** The object moves, so it is followed while the viewer decides, and time does not stop. */
  chase() {
    this.#begin()
    this.#set({ ...NOTHING, phase: 'hold', live: true })
  }

  /** The best frame of something that was followed. */
  catch(subject: Subject, seconds: number | null) {
    if (this.#state.phase === 'hold' && this.#state.live) this.#set({ subject, seconds })
  }

  /** Says which thing the current look is at, and brings other frames of it along. */
  place(where: Where, more: Promise<Evidence[]> | null = null) {
    this.#more = more
    this.#set({ where })
    void more?.then((others) => {
      // Another look may have begun, and these belong to the old one.
      if (this.#more !== more || this.#state.phase === 'look' || this.#state.recalled) return
      const views = others.map((o): View => ({ src: o.image, own: true, credit: '', caption: o.seconds === null ? 'A moment ago' : `At ${clock(o.seconds)}` }))
      this.#set({ views: [...views, ...this.#state.views].slice(0, 8) })
    }, () => {})
  }

  #begin() {
    this.#remember()
    this.#stopWork()
    this.#trail = []
    this.#more = null
  }

  /** Nothing is sent until the viewer has said which shape they meant. */
  ask() {
    if (this.#state.phase === 'hold' && this.#state.offer) this.#set({ asking: true })
  }

  /** Answering is as deliberate as looking on, so it confirms the look. */
  answer(framed: boolean, feed: Feed) {
    const { asking, offer, subject } = this.#state
    if (!asking) return
    this.#set({ subject: framed ? offer : subject, offer: null, asking: false })
    this.identify(feed)
    this.confirm()
  }

  /** Starts before confirmation, so the answer is often ready when the zoom lands. */
  identify(feed: Feed) {
    const { subject, where, live, seconds } = this.#state
    if (!subject || this.#work) return
    const known = where && this.memory.find(where)
    if (known) return this.#set({ ...known.look, phase: 'hold', live, where: known.where, recalled: true })
    this.#set({ recorded: feed.kind === 'demo' })
    const [more, at] = [this.#more, seconds ?? secondsIn(feed)]
    this.#run((on, signal) => identify(subject, feed, this.mode, on, signal, more, at))
  }

  /** Asks again about the same picture, when the first answer was not good or is from an earlier look. */
  again(feed: Feed) {
    const { phase, subject, where } = this.#state
    if (phase !== 'known' || !subject || this.#trail.length) return
    if (where) this.memory.forget(where)
    this.#stopWork()
    this.#set({ ...NOTHING, phase, subject, where, seconds: this.#state.seconds, views: this.#state.views.filter((v) => v.own) })
    this.identify(feed)
  }

  /** A finished look is kept, so that the same thing can be looked at again for nothing. */
  #remember() {
    const first = this.#trail[0] ?? this.#state
    const { where, identity, done, recorded, error } = first
    if (where && identity && !recorded && !error && (done || this.#trail.length)) this.memory.keep(where, { ...first, shown: null, from: null, done: true })
  }

  /** `from`: where on screen the object is now, when that is not where the picture of it was taken. */
  confirm(from: Rect | null = null) {
    if (this.#state.phase === 'hold') this.#set({ phase: 'known', from })
  }

  /** Puts another picture in place of the viewer's own, or goes back to it with null. */
  async show(view: View | null) {
    const { subject } = this.#state
    this.#wanted = view
    if (!view) return this.#set({ shown: null })
    const picture = await loadImage(view.src).then((img) => pictureSubject(canvasFrom(img), view.whole)).catch(() => null)
    // The viewer may have moved on while it was loading.
    if (this.#wanted !== view || this.#state.subject !== subject) return
    if (picture) return this.#set({ shown: { view, subject: picture } })
    this.#set({ views: this.#state.views.filter((v) => v !== view) })
    this.#wanted = undefined
    this.#improve()
  }

  /**
   * A blurred or tiny picture is replaced by a clear one, once the name is trusted and a picture carries it.
   * So is a record: its edge is often mistaken for that of the person on the sleeve.
   */
  #improve() {
    const { subject, identity, views, shown } = this.#state
    if (!subject || !identity || !(subject.poor || (identity.category === 'music' && !subject.framed)) || identity.check === 'checking' || identity.confidence < 0.6 || shown || this.#wanted !== undefined) return
    const view = views.find((v) => v.exact)
    if (view) void this.show(view)
  }

  /** Follows a name: an alternative, a correction, or something typed. */
  explore(name: string, { category, code, image, from = null }: { category?: Identity['category']; code?: string; image?: string; from?: Rect | null } = {}) {
    this.#stopWork()
    const previous = this.#state
    this.#wanted = undefined
    const correcting = !image && !!previous.subject && !previous.identity
    if (previous.identity) this.#trail.push(previous)
    const { identity: was, subject: seen } = previous
    const row = was && seen ? neighboursOf(name, previous.facts, was, thumbnail(seen)) : null
    this.#set({ identity: null, facts: row ? [row] : [], sources: [], views: [], figure: null, shown: null, recorded: false, error: null, done: false, named: null, finished: null, depth: this.#trail.length })
    let shown = correcting
    const show = async (src: string, signal: AbortSignal) => {
      shown = true
      const subject = await loadImage(src).then((img) => pictureSubject(canvasFrom(img))).catch(blankSubject)
      if (signal.aborted) return
      this.#set({ subject, from, shown: null })
      this.#improve()
    }
    this.#run(async (on, signal) => {
      const picture = image ? show(image, signal) : null
      await explore({ name, category, code, mode: this.mode, row: row ? '1' : undefined }, (event) => {
        if (event.t === 'identity' && !shown) {
          if (event.identity.image) void show(event.identity.image, signal)
          else this.#set({ subject: blankSubject(), from })
        }
        on(event)
      }, signal)
      await picture
    })
  }

  /** One step back, or out to the world from the first subject. */
  back() {
    if (!this.#trail.length) this.#remember()
    this.#stopWork()
    const previous = this.#trail.pop()
    this.#wanted = null
    if (previous) this.#set({ ...previous, from: null, done: true, depth: this.#trail.length })
    else this.#set(NOTHING)
  }

  release() {
    this.#remember()
    this.#stopWork()
    this.#trail = []
    if (this.#state.phase !== 'look') this.#set(NOTHING)
  }

  #stopWork() {
    this.#wanted = undefined
    this.#work?.abort()
    this.#work = null
  }

  #run(job: (on: (e: VoiEvent) => void, signal: AbortSignal) => Promise<void>) {
    const work = (this.#work = new AbortController())
    const on = (event: VoiEvent) => {
      if (work === this.#work) this.#receive(event)
    }
    job(on, work.signal).catch((error) => {
      if (work.signal.aborted) return
      console.error(error)
      fail(on, 'upstream', 'The connection dropped. Check that you are online and try again.')
    })
  }

  #receive(event: VoiEvent) {
    // A picture still loading belongs to the wrong name.
    if (event.t === 'identity' && event.replaces) this.#wanted = undefined
    this.#take(event)
    if (event.t === 'identity' || event.t === 'views') this.#improve()
  }

  #take(event: VoiEvent) {
    const s = this.#state
    switch (event.t) {
      case 'identity': return this.#set({
        identity: event.identity, error: null, named: s.named ?? event.ms,
        // The first name was wrong, so nothing found under it may stay.
        ...(event.replaces && { facts: [], views: s.views.filter((v) => v.own), figure: null, shown: null, sources: s.sources.filter((x) => x.id.startsWith('ai')) }),
      })
      // Two music services send the same sleeve, and one is enough.
      case 'views': return this.#set({ views: [...s.views, ...event.views.filter((v) => !s.views.some((x) => x.src === v.src || (x.whole && v.whole)))].slice(0, 8) })
      case 'facts': return this.#set({ facts: [...s.facts, ...event.facts] })
      case 'figure': return this.#set({ figure: event.figure })
      case 'pictures': return this.#set({
        facts: s.facts.map((f) => f.value.shape !== 'peers' ? f : {
          ...f, value: { ...f.value, peers: f.value.peers.map((p) => (event.pictures[p.name] && !p.image ? { ...p, ...event.pictures[p.name] } : p)) },
        }),
      })
      case 'source': return this.#set({ sources: trackJob(s.sources, event) })
      case 'error': return this.#set({
        error: { code: event.code, message: event.message },
        // Taken back: what was said about the guess goes with it.
        ...(event.code === 'unclear' && { identity: null, facts: [], views: [], figure: null, shown: null }),
      })
      case 'done': return this.#set({ done: true, finished: event.ms })
    }
  }
}

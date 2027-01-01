import type { Track } from '../../shared/types.ts'
import { RATE, tempoOf } from './analyse.ts'

export interface Playing {
  /** The name of the song, because its address can change when another service answers. */
  track: string | null
  /** When it was started, on the clock of the page. */
  since: number
  /** 0 to 1. */
  at: number
  problem: string | null
  /** Tempo of the songs heard so far. Null where there is no steady beat. */
  heard: Record<string, number | null>
}

const SILENT: Playing = { track: null, since: 0, at: 0, problem: null, heard: {} }
const FADE = 350

/** One extract at a time. Starting another fades the first one out. */
class Player {
  #state = SILENT
  #listeners = new Set<() => void>()
  #sound: HTMLAudioElement | null = null

  get = () => this.#state
  subscribe = (run: () => void) => {
    this.#listeners.add(run)
    return () => { this.#listeners.delete(run) }
  }
  #set(patch: Partial<Playing>) {
    this.#state = { ...this.#state, ...patch }
    this.#listeners.forEach((run) => run())
  }

  /** `measure`: it is music, so it has a tempo. */
  toggle({ name, preview }: Track, measure = true) {
    const same = this.#state.track === name
    this.#hush()
    if (same || !preview) return this.#set({ track: null, at: 0 })
    const sound = (this.#sound = new Audio(preview))
    sound.ontimeupdate = () => this.#sound === sound && this.#set({ at: sound.currentTime / (sound.duration || 30) })
    sound.onended = () => this.#sound === sound && this.#set({ track: null, at: 0 })
    this.#set({ track: name, since: performance.now(), at: 0, problem: null })
    sound.play().then(() => (measure ? this.#listen(name, preview) : undefined)).catch((error) => {
      if (this.#sound !== sound) return
      this.#set({ track: null, problem: (error as Error).name === 'NotAllowedError' ? 'Click once on the page to allow sound.' : 'This extract could not be played.' })
    })
  }

  /** Measures a song once, when somebody wanted to hear it. */
  async #listen(name: string, preview: string) {
    if (name in this.#state.heard) return
    try {
      const bytes = await fetch(preview).then((r) => r.arrayBuffer())
      const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)
      const mono = new Float32Array(audio.length)
      for (let c = 0; c < audio.numberOfChannels; c++) audio.getChannelData(c).forEach((v, i) => { mono[i] += v / audio.numberOfChannels })
      this.#set({ heard: { ...this.#state.heard, [name]: tempoOf(mono) } })
    } catch (error) {
      console.warn('The extract could not be measured.', error)
    }
  }

  #hush() {
    const sound = this.#sound
    this.#sound = null
    if (!sound) return
    const from = performance.now()
    const down = setInterval(() => {
      sound.volume = Math.max(0, 1 - (performance.now() - from) / FADE)
      if (sound.volume > 0) return
      clearInterval(down)
      sound.pause()
    }, 30)
  }

  /** When what is playing is no longer on the page. What was measured is kept. */
  rest() {
    if (!this.#state.track) return
    this.#hush()
    this.#set({ track: null, at: 0 })
  }

  /** When the viewer turns to something else. */
  stop() {
    this.#hush()
    this.#set(SILENT)
  }
}

export const player = new Player()

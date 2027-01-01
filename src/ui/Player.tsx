import { useEffect, useRef, useState } from 'react'
import type { Look } from '../session.ts'
import type { Watcher } from '../vision/tracking/watcher.ts'
import type { Feed } from '../world/feed.ts'

/** How long the controls stay once nothing calls for them. */
const LINGER = 2200
/** A film starts after this, even when following it is not ready yet. */
const PATIENCE = 4000
/** The pointer calls for them by coming this close to the top or the bottom. */
const TOP = 110
const BOTTOM = 210
/** A press that is longer or goes further was a look or a pull, and not a click. */
const CLICK_MS = 350
const CLICK_PX = 8

/**
 * Plays a film. It stops by itself while something in it is looked at, and goes on afterwards.
 * Everything on top of the picture leaves while the film is being watched, and comes back when it is of use.
 */
export function Player({ feed: { element }, look, eyes, watcher }: { feed: Extract<Feed, { kind: 'video' }>; look: Look; eyes: boolean; watcher: Watcher }) {
  const [state, setState] = useState(() => read(element))
  const [awake, setAwake] = useState(true)
  /** False for the moment before the film starts by itself, when a button to play it would only flash. */
  const [begun, setBegun] = useState(false)
  const sleep = useRef(0)
  /** It stands still for a look, and not because the viewer stopped it. */
  const waiting = useRef(false)
  const standing = look.phase === 'known' || (look.phase === 'hold' && !look.live)
  const quiet = look.phase === 'look' && state.playing && !awake && !eyes

  const refresh = () => setState(read(element))
  const wake = () => {
    setAwake(true)
    clearTimeout(sleep.current)
    sleep.current = window.setTimeout(() => setAwake(false), LINGER)
  }
  const play = () => {
    // A film that is over starts again from the beginning.
    void element.play().catch(() => {})
    refresh()
  }
  const toggle = () => {
    wake()
    setBegun(true)
    // It stands still for a look, so whoever asks for something wants it to go on.
    if (standing) waiting.current = true
    else if (element.paused) play()
    else {
      element.pause()
      refresh()
    }
  }
  const mute = () => {
    wake()
    element.muted = !element.muted
  }

  useEffect(() => {
    const events = ['play', 'pause', 'ended', 'volumechange', 'timeupdate']
    // The same answer as before draws nothing again.
    const on = () => setState((old) => { const next = read(element); return same(old, next) ? old : next })
    events.forEach((e) => element.addEventListener(e, on))
    wake()
    return () => {
      events.forEach((e) => element.removeEventListener(e, on))
      clearTimeout(sleep.current)
    }
  }, [element])

  useEffect(() => {
    if (standing) {
      if (element.paused) return
      waiting.current = true
      element.pause()
    } else if (waiting.current) {
      waiting.current = false
      play()
    }
  }, [element, standing])

  useEffect(() => {
    document.documentElement.dataset.film = quiet ? 'quiet' : 'attended'
    return () => { delete document.documentElement.dataset.film }
  }, [quiet])

  const now = useRef({ toggle, mute, look, standing, begun, play })
  now.current = { toggle, mute, look, standing, begun, play }
  useEffect(() => {
    let gone = false
    const begin = () => {
      // The viewer was quicker, or has moved on.
      if (gone || now.current.begun) return
      setBegun(true)
      wake()
      if (now.current.standing) waiting.current = true
      else now.current.play()
    }
    const timer = setTimeout(begin, PATIENCE)
    void watcher.prepare().then(begin)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [element, watcher])

  useEffect(() => {
    const stop = new AbortController()
    const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) => window.addEventListener(type, run, { signal: stop.signal, capture: true })
    let pressed: { x: number; y: number; at: number } | null = null
    on('pointermove', (e) => { if (e.clientY < TOP || e.clientY > innerHeight - BOTTOM) wake() })
    on('pointerdown', (e) => {
      const { look } = now.current
      const free = look.phase !== 'known' && !look.asking && e.isPrimary && e.button === 0
      pressed = free && e.target instanceof Element && e.target.closest('.world') && !e.target.closest('[data-ui]') ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null
    })
    on('pointerup', (e) => {
      const from = pressed
      pressed = null
      if (from && e.timeStamp - from.at < CLICK_MS && Math.hypot(e.clientX - from.x, e.clientY - from.y) < CLICK_PX) now.current.toggle()
    })
    on('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if (now.current.look.phase === 'known') return
      if (e.key === ' ') { e.preventDefault(); now.current.toggle() }
      if (e.key.toLowerCase() === 'm') now.current.mute()
    })
    return () => stop.abort()
  }, [element])

  if (look.phase !== 'look' || !begun) return null
  const { playing, ended, muted, sounds } = state
  const name = playing ? 'Pause' : ended ? 'Watch again' : 'Play'
  return (
    // Focused by a mouse, a button would keep the space bar for itself.
    <div className="player" data-ui role="group" aria-label="Film" onPointerDown={(e) => e.preventDefault()}>
      <button type="button" className="turn" aria-label={name} onClick={toggle}>
        <svg key={name} viewBox="0 0 24 24" aria-hidden="true">
          {playing ? <path d="M8.5 6v12M15.5 6v12" /> : ended ? <><path d="M6.2 8.2a7.2 7.2 0 1 1-1.3 5.2" /><path d="M5.6 4.2v4.4H10" /></> : <path className="solid" d="M8.5 5.8v12.4l10-6.2z" />}
        </svg>
      </button>
      {sounds && (
        <button type="button" className="sound" aria-label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={mute}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path className="solid" d="M4.5 9.8v4.4h3l4 3.4V6.4l-4 3.4z" />
            {muted ? <path d="m15.5 9.7 4.6 4.6m0-4.6-4.6 4.6" /> : <path d="M15 9.4a3.7 3.7 0 0 1 0 5.2M17.4 7a7 7 0 0 1 0 10" />}
          </svg>
        </button>
      )}
    </div>
  )
}

interface State { playing: boolean; ended: boolean; muted: boolean; sounds: boolean }

function read(film: HTMLVideoElement): State {
  // Only Chrome, Edge and Safari say whether there is sound. Elsewhere the button is there to be tried.
  const heard = (film as { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount
  return { playing: !film.paused && !film.ended, ended: film.ended, muted: film.muted, sounds: heard === undefined || heard > 0 }
}
const same = (a: State, b: State) => a.playing === b.playing && a.ended === b.ended && a.muted === b.muted && a.sounds === b.sounds

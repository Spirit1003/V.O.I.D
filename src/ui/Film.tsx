import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { player } from '../music/player.ts'
import type { Value } from '../../shared/types.ts'

export const FILM = 'film:play'

/** How long a film has to hold somebody before it comes closer. */
const GROW_AFTER = 1600
const LARGEST = 2.3
/** Kept free around a large film. The modes stay in view under it. */
const EDGE = 24
const FOOT = 108

/** Larger around the place it already has, so that the gaze that made it grow is still on it. */
function enlarged(el: HTMLElement): CSSProperties | null {
  const page = (el.closest('.preview-page') ?? document.documentElement).getBoundingClientRect()
  const r = el.getBoundingClientRect()
  // The preview in the sandbox is drawn smaller than it is laid out.
  const k = r.width / el.offsetWidth
  const [left, top, right, bottom] = [page.left + EDGE * k, page.top + EDGE * k, page.right - EDGE * k, page.bottom - FOOT * k]
  const by = Math.min(LARGEST, (right - left) / r.width, (bottom - top) / r.height)
  if (by < 1.15) return null
  const place = (start: number, size: number, from: number, to: number) => Math.max(from, Math.min(to - size * by, start - (size * (by - 1)) / 2))
  const x = (place(r.left, r.width, left, right) - r.left) / k
  const y = (place(r.top, r.height, top, bottom) - r.top) / k
  return { transform: `translate(${x}px, ${y}px) scale(${by})` }
}

/** Plays for as long as it is looked at, and grows when the look lasts. Nothing is loaded before that, except one still picture. */
export function Film({ value, open }: { value: Extract<Value, { shape: 'video' }>; open: string | null }) {
  const button = useRef<HTMLButtonElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [large, setLarge] = useState<CSSProperties | null>(null)
  const looked = open === FILM
  useEffect(() => {
    const toggle = () => {
      const v = video.current!
      // A block that found no room stays in the page to be measured. Its film must not play along unseen.
      if (v.closest('[inert]')) return
      if (!v.paused) return v.pause()
      player.stop()
      v.play().catch((error: Error) => {
        // Without a click first, browsers only allow a film that is silent.
        if (error.name !== 'NotAllowedError') throw error
        v.muted = true
        return v.play()
      // Looking away before it has loaded is no failure.
      }).catch((error: Error) => error.name !== 'AbortError' && setFailed(true))
    }
    window.addEventListener(FILM, toggle)
    return () => window.removeEventListener(FILM, toggle)
  }, [])
  useEffect(() => {
    if (looked) return
    video.current!.pause()
    setLarge(null)
  }, [looked])
  useEffect(() => {
    if (!looked || !playing) return
    const timer = setTimeout(() => setLarge((was) => was ?? enlarged(button.current!)), GROW_AFTER)
    return () => clearTimeout(timer)
  }, [looked, playing])
  const minutes = value.seconds && `${Math.floor(value.seconds / 60)}:${String(value.seconds % 60).padStart(2, '0')}`
  return (
    <button ref={button} type="button" className={`film ${looked ? 'on' : ''} ${playing ? 'playing' : ''} ${large ? 'large' : ''}`} style={large ?? undefined}
      data-fact={FILM} aria-label={playing ? 'Stop the film' : 'Play the film'}>
      <video ref={video} src={value.src} poster={value.poster} preload="none" playsInline
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)} />
      {!playing && <span>{failed ? 'This film could not be loaded' : <>Play{minutes && ` ${minutes}`}</>}</span>}
      <i className="press" /><i className="at" style={{ transform: `scaleX(${at})` }} />
    </button>
  )
}

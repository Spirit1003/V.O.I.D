import { type CSSProperties, useSyncExternalStore } from 'react'
import type { Track } from '../../../shared/types.ts'
import { player } from '../../music/player.ts'
import { useEnding } from '../useEnding.ts'
import { type Frame, GAP, MARGIN } from '../layout.ts'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

/** Keep looking at a song and it plays, until it is looked at again. Its tempo appears once it has been measured. */
export function Songs({ tracks, open, most = Infinity }: { tracks: Track[]; open: string | null; most?: number }) {
  const { track: playing, since, at, heard, problem } = useSyncExternalStore(player.subscribe, player.get)
  const ending = useEnding(open, playing && `track:${playing}`, since)
  const left = tracks.length - most
  return (
    <>
      <ol className="songs">
        {tracks.slice(0, most).map((t, i) => {
          const id = `track:${t.name}`
          const on = playing === t.name
          return (
            <li key={i}>
              <button type="button" data-fact={t.preview ? id : undefined} disabled={!t.preview} aria-pressed={on}
                className={`${open === id ? 'on' : ''} ${on ? 'playing' : ''} ${ending === id ? 'ending' : ''}`} style={{ '--at': on ? at : 0 } as CSSProperties}>
                <span className="song">{t.name}</span>
                <span className="unit">{on && ending === id ? 'keep looking to stop' : <>{heard[t.name] ? `${heard[t.name]} BPM ` : ''}{t.seconds ? clock(t.seconds) : ''}</>}</span>
                <i className="press" />
              </button>
            </li>
          )
        })}
      </ol>
      {left > 0 && <p className="unit rest">and {left} more</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </>
  )
}

const ROW = 33

/** The record slides out of its sleeve beside the songs, and turns while one plays. */
export function Listen({ tracks, frame, viewWidth, accent, open, credit }: { tracks: Track[]; frame: Frame; viewWidth: number; accent: string; open: string | null; credit: string }) {
  const { track } = useSyncExternalStore(player.subscribe, player.get)
  const { object } = frame
  const disc = Math.min(object.h, object.w * 1.1) * 0.94
  const out = disc * 0.38
  const x = object.x + object.w + out + GAP
  const most = Math.max(3, Math.floor((frame.bottom - frame.top - 60) / ROW))
  const height = Math.min(tracks.length, most) * ROW
  const y = Math.max(frame.top, object.y + (object.h - height) / 2 - 20)
  return (
    <>
      <div className="slot" style={{ transform: `translate(${object.x + object.w}px, ${object.y + (object.h - disc) / 2}px)`, width: out, height: disc }} aria-hidden="true">
        <div className={`disc ${track ? 'turning' : ''}`} style={{ width: disc, height: disc, left: out - disc, '--accent': accent } as CSSProperties} />
      </div>
      <section className="tracklist" style={{ transform: `translate(${x}px, ${y}px)`, width: Math.min(400, viewWidth - x - MARGIN) }}>
        <h3>Listen <span className="unit">30 second extracts from {credit}</span></h3>
        <Songs tracks={tracks} open={open} most={most} />
      </section>
    </>
  )
}

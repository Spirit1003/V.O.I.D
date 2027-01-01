import { type CSSProperties, useSyncExternalStore } from 'react'
import type { Recording } from '../../shared/types.ts'
import { player } from '../music/player.ts'
import { useEnding } from './useEnding.ts'

/** A sign for sound, not a measurement: iNaturalist does not let a page read its recordings, only play them. */
const WAVE = Array.from({ length: 40 }, (_, i) => 0.16 + 0.84 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.31 + 0.5)))

const Speaker = ({ stop }: { stop: boolean }) => stop ? (
  <svg className="speaker" viewBox="0 0 24 24" aria-hidden="true"><rect className="body" x="6.5" y="6.5" width="11" height="11" rx="1.5" /></svg>
) : (
  <svg className="speaker" viewBox="0 0 24 24" aria-hidden="true">
    <path className="body" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path className="arc" d="M15 9.2a4 4 0 0 1 0 5.6" />
    <path className="arc" d="M17.6 6.6a7.6 7.6 0 0 1 0 10.8" />
  </svg>
)

/** Recordings of the thing itself. A look starts one, and it plays on until it is looked at again. */
export function Sounds({ sounds, open }: { sounds: Recording[]; open: string | null }) {
  const { track, since, at, problem } = useSyncExternalStore(player.subscribe, player.get)
  const ending = useEnding(open, track && `track:${track}`, since)
  return (
    <>
      <ul className="sounds">
        {sounds.map((s) => {
          const id = `track:${s.name}`
          const playing = track === s.name
          const stops = ending === id
          return (
            <li key={s.src}>
              <button type="button" data-fact={id} aria-pressed={playing} aria-label={playing ? `Stop ${s.name}` : `Listen to ${s.name}`}
                className={`${open === id ? 'on' : ''} ${playing ? 'playing' : ''} ${stops ? 'ending' : ''}`} style={{ '--at': playing ? at : 0 } as CSSProperties}>
                <Speaker stop={playing && stops} />
                <span className="wave" aria-hidden="true">
                  {WAVE.map((h, i) => <i key={i} className={playing && i / WAVE.length < at ? 'heard' : ''} style={{ height: `${h * 100}%` }} />)}
                </span>
                <span className="caption-of-sound"><b>{s.name}</b> {!playing ? 'look to listen' : stops ? 'keep looking to stop' : 'playing'}</span>
                <i className="press" />
              </button>
            </li>
          )
        })}
      </ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </>
  )
}

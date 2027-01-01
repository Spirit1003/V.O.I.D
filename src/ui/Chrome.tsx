import { type PointerEvent, type ReactNode, useRef, useState } from 'react'
import type { Health } from '../../shared/types.ts'
import type { Settings } from '../App.tsx'
import { PACES, type PaceName } from '../attention/dwell.ts'
import { SANDBOX } from '../sandbox/enabled.ts'
import type { Look, Pick, Session } from '../session.ts'
import type { Effort } from '../vision/tracking/policy.ts'
import { DEMO_IDS, type Feed, type Imported, isImported, SAMPLE_IDS } from '../world/feed.ts'
import { ONLINE } from '../place.ts'

/** What happens between a look and a page, in order. */
const PIPELINE = [
  ['Gaze', 'your mouse, or your eyes through a webcam'],
  ['Dwell', 'keep looking, and that is the click'],
  ['Cut out', 'segmented on your own machine'],
  ['Identify', 'one vision model call, a second if in doubt'],
  ['Retrieve', 'free data sources, asked in parallel'],
  ['Compose', 'laid out in under 1 ms, no generated UI'],
]

/** The pupil and the light follow the gaze. Written to the element, so nothing renders again. */
function follow(e: PointerEvent<HTMLElement>) {
  const page = e.currentTarget
  page.style.setProperty('--x', `${e.clientX}px`)
  page.style.setProperty('--y', `${e.clientY}px`)
  const eye = page.querySelector('.eyeball')!.getBoundingClientRect()
  const dx = e.clientX - eye.x - eye.width / 2
  const dy = e.clientY - eye.y - eye.height / 2
  const far = Math.max(Math.hypot(dx, dy), 260)
  page.style.setProperty('--dx', `${(dx / far) * 17}px`)
  page.style.setProperty('--dy', `${(dy / far) * 17}px`)
}

/** Opens the computer's own file window. Browsers only allow that right after a click or a key, so looking cannot do it. */
function OpenFiles({ onFiles, onChoosing, className, children }: { onFiles: (files: File[]) => void; onChoosing: () => void; className?: string; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={className} onClick={() => { onChoosing(); input.current!.click() }}>{children}</button>
      <input ref={input} type="file" hidden multiple accept="image/*,video/*,.mkv,.mov" onChange={(e) => {
        onFiles([...e.target.files!])
        // So that the same file can be chosen twice in a row.
        e.target.value = ''
      }} />
    </>
  )
}

export function Start({ health, problem, opening, onCamera, onDemo, onFiles, onChoosing }: { health: Health | null; problem: string; opening: boolean; onCamera: () => void; onDemo: () => void; onFiles: (files: File[]) => void; onChoosing: () => void }) {
  return (
    <section className="start" data-ui onPointerMove={follow}>
      <header>
        <h1 aria-label="V.O.I.D">
          V<i>.</i>
          <svg className="eyeball" viewBox="0 0 100 100" aria-hidden="true">
            <circle className="iris" cx="50" cy="50" r="42" pathLength="1" />
            <circle className="pupil" cx="50" cy="50" r="13" />
          </svg>
          <i>.</i>I<i>.</i>D
        </h1>
        <p className="meaning"><b>V</b>isual <b>O</b>bject <b>I</b>dentification &amp; <b>D</b>iscovery</p>
      </header>
      <p className="pitch">A research project on the image search engine of the future: <em>no shutter, no keyboard</em>, just look at a thing until it lifts out of the world.</p>
      {/* Resting on a choice takes it, as everywhere else. The fill in the stylesheet is the timer. */}
      <div className="choices">
        <button type="button" className="primary" onClick={onDemo} onAnimationEnd={(e) => e.currentTarget.click()}>Try the demo</button>
        <button type="button" onClick={onCamera} onAnimationEnd={(e) => e.currentTarget.click()}>Use my camera</button>
        <OpenFiles onFiles={onFiles} onChoosing={onChoosing} className="by-hand">{opening ? 'Opening' : 'Open photos or a film'}</OpenFiles>
      </div>
      <p className="aside">You can also drop files anywhere on this page. They stay on this computer.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {ONLINE && (
        <p className="aside">This online demo cuts out whatever you look at, but only knows its own eleven pictures. To recognise anything else, run it yourself: github.com/Spirit1003/V.O.I.D</p>
      )}
      {!ONLINE && health && !health.vision && (
        <p className="aside">No AI key is set, so the camera can isolate objects but you will have to name them. The demo needs no key.</p>
      )}
      <ol className="pipeline">
        {PIPELINE.map(([step, how]) => <li key={step}><b>{step}</b>{how}</li>)}
      </ol>
    </section>
  )
}

const DEMO_LABELS: Record<string, string> = { moka: 'Moka pot', fox: 'Red fox', nutella: 'Nutella', camera: 'Leica M3', animal: 'Wolf', building: 'Eiffel Tower', perfume: 'Chanel No. 5', chemical: 'Aspirin', antique: 'Penny Black', unknown: 'Handmade vase', album: 'Kind of Blue' }
const PACE_LABELS: Record<PaceName, string> = { quick: 'Quick', natural: 'Natural', deliberate: 'Deliberate' }

const EFFORT_LABELS: Record<Effort | 'auto', [string, string]> = { auto: ['Automatic', 'as fast as it can'], fast: ['Light', 'saves power'], balanced: ['Balanced', ''], high: ['Thorough', 'more often'] }

const PICK_LABELS: Record<Pick['by'], [string, string]> = { edge: ['Its own edge', 'asks if unclear'], circle: ['A circle', 'for parts'], square: ['A square', 'for parts'] }

interface ControlsProps {
  feed: Feed
  /** The hint has been read, and only a problem brings it back. */
  told: boolean
  library: Imported[]
  opening: boolean
  onOpen: (item: Imported) => void
  onFiles: (files: File[]) => void
  /** The file window is about to open. */
  onChoosing: () => void
  onRemove: (item: Imported) => void
  /** The source moves, so things in it can be followed. */
  moving: boolean
  settings: Settings
  onSettings: (s: Settings) => void
  onResize: (factor: number) => void
  onCamera: () => void
  onDemo: (id: string) => void
  problem: string
  health: Health | null
  /** Whether the eyes steer, instead of the mouse. */
  eyes: boolean
  onEyes: () => void
  onMouse: () => void
}

export function Controls({ feed, told, library, opening, onOpen, onFiles, onChoosing, onRemove, moving, settings, onSettings, onResize, onCamera, onDemo, problem, health, eyes, onEyes, onMouse }: ControlsProps) {
  const [open, setOpen] = useState(false)
  const framed = settings.pick !== 'edge'
  const rest = framed ? `Put the ${settings.pick} on` : eyes ? 'Look at' : 'Rest your pointer on'
  const mine = isImported(feed)
  const more = mine && !framed ? ' Scroll to go closer.' : eyes ? '' : framed ? ' Scroll to resize it. F changes the shape.' : ' Press F to frame just a part.'
  return (
    <>
      <nav className="feeds" data-ui aria-label="What to look at">
        <button type="button" aria-pressed={feed.kind === 'camera'} onClick={onCamera}>Camera</button>
        <OpenFiles onFiles={onFiles} onChoosing={onChoosing}>{opening ? 'Opening' : 'Open files'}</OpenFiles>
        {library.map((item) => (
          <span key={item.id} className="opened">
            <button type="button" aria-pressed={feed === item} title={item.name} onClick={() => onOpen(item)}>{item.name}</button>
            <button type="button" aria-label={`Close ${item.name}`} onClick={() => onRemove(item)}>×</button>
          </span>
        ))}
        {/* Somebody with pictures of their own needs the room, and one demo is enough to get back to the others. */}
        {[...DEMO_IDS, ...SAMPLE_IDS].slice(0, mine ? 1 : undefined).map((id) => (
          <button key={id} type="button" aria-pressed={feed.kind === 'demo' && feed.scene.id === id} onClick={() => onDemo(id)}>{DEMO_LABELS[id]}</button>
        ))}
      </nav>
      <div className="settings" data-ui>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Settings</button>
        {open && (
          <div className="settings-panel">
            <fieldset>
              <legend>Look with</legend>
              <label><input type="radio" name="look" checked={!eyes} onChange={onMouse} />Mouse</label>
              <label><input type="radio" name="look" checked={eyes} onChange={onEyes} />Eyes <span>webcam</span></label>
              {eyes && <button type="button" className="again" onClick={onEyes}>Calibrate again</button>}
            </fieldset>
            <fieldset>
              <legend>Pick things out by</legend>
              {(Object.keys(PICK_LABELS) as Pick['by'][]).map((p) => (
                <label key={p}>
                  <input type="radio" name="pick" checked={settings.pick === p} onChange={() => onSettings({ ...settings, pick: p })} />
                  {PICK_LABELS[p][0]} <span>{PICK_LABELS[p][1]}</span>
                </label>
              ))}
              {framed && (
                <p className="resize">
                  <button type="button" onClick={() => onResize(1 / 1.2)}>Smaller</button>
                  <button type="button" onClick={() => onResize(1.2)}>Larger</button>
                </p>
              )}
            </fieldset>
            <fieldset>
              <legend>How long to look</legend>
              {(Object.keys(PACES) as PaceName[]).map((p) => (
                <label key={p}>
                  <input type="radio" name="pace" checked={settings.pace === p} onChange={() => onSettings({ ...settings, pace: p })} />
                  {PACE_LABELS[p]} <span>{(PACES[p].confirm / 1000).toFixed(1)} s</span>
                </label>
              ))}
            </fieldset>
            {moving && (
              <fieldset>
                <legend>Follow moving things</legend>
                {(Object.keys(EFFORT_LABELS) as (Effort | 'auto')[]).map((e) => (
                  <label key={e}>
                    <input type="radio" name="effort" checked={settings.effort === e} onChange={() => onSettings({ ...settings, effort: e })} />
                    {EFFORT_LABELS[e][0]} <span>{EFFORT_LABELS[e][1]}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              <input type="checkbox" checked={settings.mirrored} onChange={(e) => onSettings({ ...settings, mirrored: e.target.checked })} />
              Mirror the camera
            </label>
            {SANDBOX && <p><a href="/sandbox">Open the sandbox</a> to make your own archetypes and tune what is shown.</p>}
          </div>
        )}
      </div>
      <p className={`hint ${told && !problem ? 'told' : ''}`}>
        {problem ? <span role="alert" className="problem">{problem}</span>
          : feed.kind === 'demo' ? `${rest} the ${feed.scene.label.toLowerCase()} and keep ${eyes ? 'looking' : 'it there'}.${more}`
          : mine && health?.vision ? `${rest} something and keep ${eyes ? 'looking' : 'it there'}.${more} The file stays here. Only the part you pick is sent to ${health.sentTo}.`
          : health?.vision ? `${rest} something and keep ${eyes ? 'looking' : 'it there'}.${more}`
          : ONLINE ? `${rest} something to cut it out. Naming it needs the full version.`
          : `${rest} something. Without an AI key, you name it.`}
      </p>
      {feed.kind === 'demo' && <a className="photo-credit" data-ui href={feed.scene.creditUrl} target="_blank" rel="noreferrer">{feed.scene.credit}</a>}
    </>
  )
}

/** One step back, or out to the world. */
export function Leave({ look: { depth }, session }: { look: Look; session: Session }) {
  return <button type="button" className="leave" data-ui onClick={() => session.back()}>{depth > 0 ? 'Go back' : 'Look around'} <kbd>Esc</kbd></button>
}

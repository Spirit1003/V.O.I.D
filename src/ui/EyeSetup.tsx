import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { DOTS, errorOf, fit, GRID_DOTS, type Sample } from '../attention/eyes/calibration.ts'
import { eyeGaze, type EyeGaze, type EyeMark, windowOrigin } from '../attention/eyes/gaze.ts'
import type { EyeTracker } from '../attention/eyes/tracker.ts'

/** Time for the eyes to arrive at a dot, then how much good footage is needed there. */
const ARRIVE = 700
const FRAMES = 22

interface Result { gaze: EyeGaze; error: number }
interface Props { tracker: EyeTracker; onDone: (gaze: EyeGaze) => void; onCancel: () => void }

/** Learns how this viewer's eyes relate to this screen. Takes about 20 seconds. */
export function EyeSetup({ tracker, onDone, onCancel }: Props) {
  const { status, face, problem } = useSyncExternalStore(tracker.subscribe, tracker.get)
  const [step, setStep] = useState<number | 'ready' | 'result'>('ready')
  const [result, setResult] = useState<Result | null>(null)
  const samples = useRef<{ sample: Sample; dot: number; shut: number }[]>([])
  const ring = useRef<HTMLElement>(null)

  useEffect(() => { void tracker.start() }, [tracker])

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      onCancel()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [onCancel])

  useEffect(() => {
    if (typeof step !== 'number') return
    const dot = DOTS[step]
    const began = performance.now()
    let taken = 0
    return tracker.onReading((reading, now) => {
      // Waits for the viewer: no face or shut eyes simply pauses the dot.
      if (!reading || reading.shut > 0.65 || now - began < ARRIVE || taken >= FRAMES) return
      const o = windowOrigin()
      samples.current.push({ dot: step, shut: reading.shut, sample: { features: reading.features, at: { x: o.x + dot.x * innerWidth, y: o.y + dot.y * innerHeight } } })
      taken++
      ring.current?.style.setProperty('--taken', String(taken / FRAMES))
      if (taken < FRAMES) return
      if (step + 1 < DOTS.length) return setStep(step + 1)
      const all = samples.current
      const only = (keep: (d: number) => boolean) => all.filter((s) => keep(s.dot)).map((s) => s.sample)
      // Judged on dots it has not seen, then learned from all of them.
      const error = errorOf(fit(only((d) => d < GRID_DOTS)), only((d) => d >= GRID_DOTS))
      const lids = all.map((s) => s.shut).sort((a, b) => a - b)
      // Looking down half closes the lids, so "shut" has to be clearly more than that.
      const shutAt = Math.min(0.75, Math.max(0.5, lids[Math.floor(lids.length * 0.95)] + 0.15))
      setResult({ error, gaze: eyeGaze(tracker, fit(only(() => true)), error, shutAt) })
      setStep('result')
    })
  }, [step, tracker])

  const begin = () => {
    samples.current = []
    setStep(0)
  }

  if (typeof step === 'number') {
    const { x, y } = DOTS[step]
    return (
      <section className="eye-setup" data-ui aria-label="Calibration">
        <i key={step} ref={ring} className="dot" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
        <p className={`count ${face ? '' : 'problem'}`} role="status">{face ? `Look at the dot. ${step + 1} of ${DOTS.length}` : 'Your face is out of view'}</p>
      </section>
    )
  }
  return (
    <section className="eye-setup" data-ui aria-label="Eye control">
      <div className="eye-card">
        {step === 'result' && result ? (
          <>
            <h2>{verdict(result.error).title}</h2>
            <p>Your gaze lands about {Math.round(result.error)} pixels from where you look. {verdict(result.error).advice}</p>
            <div className="choices">
              <button type="button" className={result.error < POOR ? 'primary' : ''} onClick={() => onDone(result.gaze)}>Use my eyes</button>
              <button type="button" className={result.error < POOR ? '' : 'primary'} onClick={begin}>Calibrate again</button>
              <button type="button" onClick={onCancel}>Keep the mouse</button>
            </div>
          </>
        ) : (
          <>
            <h2>Steer with your eyes</h2>
            <p>Follow {DOTS.length} dots with your eyes for about 20 seconds. Sit at your usual distance, keep your head fairly still, and have light on your face.</p>
            <ul>
              <li>Keep looking at something to choose it, or at a button to press it.</li>
              <li>Close both eyes for a second to go back.</li>
              <li>The webcam picture used for this never leaves your computer.</li>
            </ul>
            <p role="status" className={problem ? 'problem' : 'state'}>
              {problem || (status !== 'on' ? 'Starting the webcam' : face ? 'I can see your eyes.' : 'I cannot see your face yet.')}
            </p>
            <div className="choices">
              {status === 'failed'
                ? <button type="button" className="primary" onClick={() => tracker.start()}>Try again</button>
                : <button type="button" className="primary" disabled={status !== 'on' || !face} onClick={begin}>Start</button>}
              <button type="button" onClick={onCancel}>Keep the mouse</button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

const POOR = 200
const verdict = (error: number) =>
  error < 110 ? { title: 'That works well', advice: 'Targets pull your gaze in, so this is accurate enough.' }
    : error < POOR ? { title: 'Good enough to use', advice: 'Big targets will be easy. Small ones may take a second try.' }
    : { title: 'Not accurate enough yet', advice: 'Try more light on your face, sit a little closer, and keep your head still.' }

/** Shows where the eyes are being read, and fills while a button is being pressed. */
export function EyeMarker({ gaze }: { gaze: EyeGaze }) {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => gaze.onMark(({ at, on, press }: EyeMark) => {
    const { style, dataset } = el.current!
    dataset.on = at ? on : 'away'
    if (at) style.transform = `translate(${at.x}px, ${at.y}px)`
    style.setProperty('--press', String(press))
  }), [gaze])
  return <div ref={el} className="eye-marker" data-on="away" aria-hidden="true"><i /></div>
}

import type { Point } from '../../world/mapping.ts'
import type { GazeListener, GazeSource } from '../gaze.ts'
import { type Calibration, predict } from './calibration.ts'
import { Blinks, snap, Steady, type Target } from './steady.ts'
import type { EyeTracker } from './tracker.ts'

/** How long to look at a button before it is pressed. */
export const PRESS_AFTER = 1200
/** Losing the face for a moment is normal. Longer means the viewer has left. */
const GONE_AFTER = 350

/** What the marker on screen shows. */
export interface EyeMark { at: Point | null; on: 'world' | 'fact' | 'control'; press: number }

export interface EyeGaze extends GazeSource {
  onMark(run: (mark: EyeMark) => void): () => void
}

/** Calibration is kept in screen positions, so moving or resizing the window does not spoil it. */
export const windowOrigin = (): Point => ({ x: screenX + (outerWidth - innerWidth) / 2, y: screenY + (outerHeight - innerHeight) })

const CONTROLS = '[data-ui] button:not(:disabled), button[data-ui]:not(:disabled), [data-ui] label:has(input[type=radio], input[type=checkbox])'

/** Turns eye readings into the same events the mouse gives, so nothing else in the app has to know. */
export function eyeGaze(tracker: EyeTracker, calibration: Calibration, error: number, shutAt: number): EyeGaze {
  const reach = Math.min(170, Math.max(70, error * 1.2))
  const listeners = new Set<GazeListener>()
  const marks = new Set<(mark: EyeMark) => void>()
  const steady = new Steady()
  const blinks = new Blinks(shutAt)
  let current: Element | null = null
  let since = 0
  let pressed: Element | null = null
  let lastSeen = 0
  let away = true

  const say = (p: Point | null) => listeners.forEach((l) => l.gaze(p))
  const mark = (m: EyeMark) => marks.forEach((run) => run(m))
  const leave = () => {
    current = pressed = null
    steady.reset()
    if (away) return
    away = true
    say(null)
    mark({ at: null, on: 'world', press: 0 })
  }

  const update = (at: Point, now: number) => {
    away = false
    const elements = new Map<string, Element>()
    const targets: Target[] = []
    const add = (el: Element, control: boolean) => {
      const { x, y, width: w, height: h } = el.getBoundingClientRect()
      if (!w || !h || x > innerWidth || y > innerHeight || x + w < 0 || y + h < 0) return
      const id = String(elements.size)
      elements.set(id, el)
      targets.push({ id, rect: { x, y, w, h }, control })
    }
    // While an object is being chosen, only the object matters.
    const world = document.querySelector('.world')
    const asking = world?.classList.contains('asking')
    if (asking) document.querySelectorAll('.question button').forEach((el) => add(el, true))
    else if (!world?.classList.contains('hold')) document.querySelectorAll(CONTROLS).forEach((el) => add(el, true))
    // A film that has grown lies over other things, and they must not pull the gaze off it.
    const film = document.querySelector('.film.large')
    const over = film?.getBoundingClientRect()
    if (film && over && at.x > over.left && at.x < over.right && at.y > over.top && at.y < over.bottom) {
      elements.clear()
      targets.length = 0
      add(film, false)
    // The object is large enough to be found without help, and would win over the buttons on it.
    } else document.querySelectorAll('[data-fact]:not([data-fact="object"])').forEach((el) => add(el, false))
    const known = !!world?.classList.contains('known')
    const before = [...elements].find(([, el]) => el === current)?.[0] ?? null
    // Over the world a button has to be looked at directly, or it would steal objects near it.
    const hit = snap(at, targets, known || asking ? reach : reach * 0.45, { w: innerWidth, h: innerHeight }, before)
    const el = hit ? elements.get(hit.id)! : null
    if (el !== current) [current, since] = [el, now]
    if (el !== pressed) pressed = null

    if (!hit || !el) {
      say(at)
      return mark({ at, on: 'world', press: 0 })
    }
    const r = hit.rect
    const large = r.w * r.h > innerWidth * innerHeight * 0.2
    const spot = large ? at : { x: Math.min(innerWidth - 2, Math.max(1, r.x + r.w / 2)), y: Math.min(innerHeight - 2, Math.max(1, r.y + r.h / 2)) }
    if (!hit.control) {
      say(spot)
      return mark({ at: spot, on: 'fact', press: 0 })
    }
    say(null)
    const press = pressed ? 0 : Math.min(1, (now - since) / PRESS_AFTER)
    mark({ at: spot, on: 'control', press })
    if (press >= 1) {
      // Once per visit, so looking on does not press it again.
      pressed = el
      ;(el as HTMLElement).click()
    }
  }

  let stop: (() => void) | null = null
  const start = () => {
    const quit = new AbortController()
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') listeners.forEach((l) => l.cancel()) }, { signal: quit.signal })
    window.addEventListener('blur', leave, { signal: quit.signal })
    const off = tracker.onReading((reading, now) => {
      if (!reading) {
        if (now - lastSeen > GONE_AFTER) leave()
        return
      }
      lastSeen = now
      const lids = blinks.update(reading.shut, now)
      if (lids === 'long') {
        leave()
        listeners.forEach((l) => l.cancel())
      }
      // Nothing changes during a blink: the iris is hidden and any position would be a guess.
      if (lids !== 'open') return
      const p = predict(calibration, reading.features)
      const o = windowOrigin()
      const clear = { x: Math.min(innerWidth - 1, Math.max(0, p.x - o.x)), y: Math.min(innerHeight - 1, Math.max(0, p.y - o.y)) }
      // Looking well past the edge means looking away.
      if (Math.hypot(p.x - o.x - clear.x, p.y - o.y - clear.y) > reach * 2.5) return leave()
      update(steady.update(clear, now), now)
    })
    return () => {
      quit.abort()
      off()
      leave()
    }
  }

  return {
    name: 'Eyes',
    radius: reach,
    subscribe(listener) {
      listeners.add(listener)
      stop ??= start()
      return () => {
        listeners.delete(listener)
        if (listeners.size) return
        stop?.()
        stop = null
      }
    },
    onMark(run) {
      marks.add(run)
      return () => { marks.delete(run) }
    },
  }
}

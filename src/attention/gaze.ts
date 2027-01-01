import type { Point } from '../world/mapping.ts'

/**
 * Where attention comes from. The rest of the app only knows this interface, so an
 * eye tracker replaces the mouse by implementing it.
 *
 * - `gaze(null)` means attention is not on the world: eyes closed, off screen, or on a control.
 * - `cancel` is a deliberate stop. A blink detector would raise it, or `select`.
 */
export interface GazeListener {
  gaze(point: Point | null): void
  cancel(): void
  select?(): void
}

export interface GazeSource {
  readonly name: string
  /** How far a steady gaze may wander, in pixels. Webcam eye tracking needs far more than a mouse. */
  readonly radius: number
  subscribe(listener: GazeListener): () => void
}

const onControl = (e: Event) => e.target instanceof Element && !!e.target.closest('[data-ui]')
const onFact = (e: Event) => e.target instanceof Element && !!e.target.closest('[data-fact]')

export const mouseGaze: GazeSource = {
  name: 'Mouse',
  radius: 34,
  subscribe(listener) {
    const stop = new AbortController()
    const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) =>
      window.addEventListener(type, run, { signal: stop.signal })
    const look = (e: PointerEvent) => listener.gaze(onControl(e) ? null : { x: e.clientX, y: e.clientY })
    on('pointermove', look)
    // A finger looks by pressing and holding, and stops looking by lifting.
    on('pointerdown', (e) => e.pointerType !== 'mouse' && look(e))
    on('pointerup', (e) => e.pointerType !== 'mouse' && listener.gaze(null))
    on('pointercancel', () => listener.gaze(null))
    on('blur', () => listener.gaze(null))
    document.documentElement.addEventListener('pointerleave', () => listener.gaze(null), { signal: stop.signal })
    on('click', (e) => {
      // A button that replaced itself is no longer in the page, and nobody clicked beside it.
      if (e.target instanceof Element && !e.target.isConnected) return
      if (e.button === 0 && !onControl(e) && !onFact(e) && (e as PointerEvent).pointerType !== 'touch') listener.cancel()
    })
    on('keydown', (e) => e.key === 'Escape' && listener.cancel())
    return () => stop.abort()
  },
}

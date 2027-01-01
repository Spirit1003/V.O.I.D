import { useEffect, useRef, useState } from 'react'
import type { GazeSource } from '../attention/gaze.ts'
import { OBJECT } from './Offer.tsx'

const OPEN_AFTER = 170
const CLOSE_AFTER = 260
/** The gaze crosses a lot on its way. What moves or fills when looked at waits until it has really stopped there. */
const SETTLE_AFTER = 500
const LIVELY = /^(object|stage)$|^(film|track|view|peer|name|colour|tell):/
export const openAfter = (id: string) => (LIVELY.test(id) ? SETTLE_AFTER : OPEN_AFTER)
/** How long to keep looking at an alternative before it becomes the subject. */
export const FOLLOW_AFTER = 1300
/** The gaze is on the object already when it is lifted out, so there it takes a longer look to mean something. */
const OFFER_AFTER = 2400

/**
 * Looking at information works like looking at the world: rest on it and it opens.
 * It uses the same gaze source, so an eye tracker would drive this too.
 */
export function useAttention(source: GazeSource, active: boolean, onFollow: (id: string) => void) {
  const [open, setOpen] = useState<string | null>(null)
  const follow = useRef(onFollow)
  follow.current = onFollow

  useEffect(() => {
    if (!active) return setOpen(null)
    let over: string | null = null
    let timer = 0
    let commit = 0
    const attend = (id: string | null, now = false) => {
      if (id === over) return
      over = id
      clearTimeout(timer)
      clearTimeout(commit)
      const wait = id ? openAfter(id) : CLOSE_AFTER
      timer = window.setTimeout(() => {
        // What was left closes on time, also when the next thing still waits.
        if (now || wait <= CLOSE_AFTER) return setOpen(id)
        setOpen(null)
        timer = window.setTimeout(() => setOpen(id), wait - CLOSE_AFTER)
      }, now ? 0 : Math.min(wait, CLOSE_AFTER))
      if (id && !now) commit = window.setTimeout(() => follow.current(id), (id === OBJECT ? OFFER_AFTER : FOLLOW_AFTER) + openAfter(id) - OPEN_AFTER)
    }
    const idOf = (el: Element | null) => el?.closest<HTMLElement>('[data-fact]')?.dataset.fact ?? null
    const stop = source.subscribe({
      gaze: (p) => attend(p && idOf(document.elementFromPoint(p.x, p.y))),
      cancel: () => {},
    })
    const focus = (e: FocusEvent) => attend(idOf(e.target as Element), true)
    const blur = () => attend(null, true)
    // A tap or Enter follows straight away.
    const click = (e: MouseEvent) => {
      const id = idOf(e.target as Element)
      if (!id) return
      clearTimeout(commit)
      attend(id, true)
      follow.current(id)
    }
    window.addEventListener('focusin', focus)
    window.addEventListener('focusout', blur)
    window.addEventListener('click', click)
    return () => {
      stop()
      clearTimeout(timer)
      clearTimeout(commit)
      window.removeEventListener('focusin', focus)
      window.removeEventListener('focusout', blur)
      window.removeEventListener('click', click)
    }
  }, [source, active])

  return open
}

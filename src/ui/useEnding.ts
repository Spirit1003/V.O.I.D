import { useLayoutEffect, useState } from 'react'

/** A sound that began this shortly before was started by the same look or click. */
const SAME_GESTURE = 400

/**
 * Sound goes on when the gaze leaves, because it is listened to and not looked at. Coming back to it
 * therefore means the opposite of the first time. Says which one is being looked at again, so it can show that.
 */
export function useEnding(open: string | null, sounding: string | null, since: number) {
  const [ending, setEnding] = useState<string | null>(null)
  useLayoutEffect(() => {
    setEnding(open && open === sounding && performance.now() - since > SAME_GESTURE ? open : null)
  }, [open])
  return ending === open ? ending : null
}

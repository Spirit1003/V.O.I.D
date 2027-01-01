import { useEffect, useMemo, useState } from 'react'
import type { Fact, View } from '../../shared/types.ts'
import { coloursIn, paletteFact, paletteGap } from '../vision/palette.ts'
import { pictureSubject, type Subject } from '../vision/subject.ts'
import { canvasFrom, loadImage } from '../world/feed.ts'

/**
 * How close a known picture has to come. Colours cannot prove that two pictures show the same thing: in the
 * demo pictures, a moka pot and a fox came as close as 0.05. So this only lets a better photograph refine
 * colours that already agree, and never turns a green hoodie into the brown one from an encyclopedia.
 * One maker prints one label, so a brand allows more.
 */
const CLOSE = { any: 0.06, brand: 0.12 }

/** Smaller copies exist for the pictures that come from Wikimedia, and they are already on the page. */
export const small = (src: string) => src.replace(/\/960px-/, '/250px-')

/** The object's own colours: from a known picture when one clearly shows the same thing, otherwise corrected for the light. */
export function useColours(own: Subject, views: View[], branded: boolean): Fact | null {
  const seen = useMemo(() => paletteFact(own.cutout, own.relit), [own])
  const [known, setKnown] = useState<{ own: Subject; fact: Fact } | null>(null)
  useEffect(() => {
    // A photograph taken in good light says it best itself.
    const likely = views.filter((v) => v.whole || (v.exact && own.relit)).slice(0, 5)
    if (!likely.length || seen?.value.shape !== 'palette') return
    let live = true
    const mine = seen.value.colours
    void Promise.all(likely.map(async (view) => {
      const colours = await loadImage(small(view.src)).then((img) => coloursIn(pictureSubject(canvasFrom(img), view.whole).cutout)).catch(() => [])
      return { view, colours, gap: colours.length > 1 ? (view.whole ? 0 : paletteGap(mine, colours)) : Infinity }
    })).then((found) => {
      const best = found.sort((a, b) => a.gap - b.gap)[0]
      if (!live || best.gap > (branded ? CLOSE.brand : CLOSE.any)) return
      setKnown({ own, fact: { ...seen, value: { shape: 'palette', colours: best.colours }, detail: `From “${best.view.caption ?? 'a known picture'}”.` } })
    })
    return () => { live = false }
  }, [own, seen, views, branded])
  return known?.own === own ? known.fact : seen
}

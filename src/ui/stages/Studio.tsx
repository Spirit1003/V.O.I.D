import type { Frame } from '../layout.ts'
import { MARGIN } from '../layout.ts'

interface Props { colours: { hex: string; share: number }[]; frame: Frame; viewWidth: number; open: string | null }

/** The object stands on its own colours, each as wide as its share. Look at one and it rises, keep looking and it can be copied. */
export function Studio({ colours, frame: { object }, viewWidth, open }: Props) {
  // Small accents stay wide enough to read and to look at.
  const wide = colours.map((c) => Math.max(0.09, c.share))
  const total = wide.reduce((s, w) => s + w, 0)
  return (
    <ul className="swatches" style={{ transform: `translateY(${object.y + object.h}px)`, left: MARGIN, width: viewWidth - 2 * MARGIN }}>
      {colours.map(({ hex, share }, i) => {
        const id = `colour:${hex}`
        return (
          <li key={hex} data-fact={id} tabIndex={0} className={open === id ? 'on' : open ? 'off' : ''} style={{ flexGrow: wide[i] / total, '--i': i } as React.CSSProperties}>
            <span className="swatch" style={{ background: hex }} />
            <strong>{hex}</strong> {Math.round(share * 100)}%
          </li>
        )
      })}
    </ul>
  )
}

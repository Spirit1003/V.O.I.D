import { useEffect, useRef } from 'react'
import { loadImage } from '../../world/feed.ts'
import type { Size } from '../../world/mapping.ts'
import type { Frame } from '../layout.ts'
import { LAND } from './land.ts'

interface Props {
  tiles: [string, string] | null
  count?: number
  /** The one place where it stands, instead of many where it was seen. */
  point?: { lat: number; lon: number; name?: string }
  frame: Frame
  view: Size
  accent: string
  open: boolean
}

/** Longitude spans 360 units; Antarctica is cropped away. */
const [MAP_W, MAP_H] = [360, 148]
const SCALE = 4.5
const FLAT = Math.cos((72 * Math.PI) / 180)

/** The map is the ground the animal stands on. Looking at it tips it up to be read. */
export function Territory({ tiles, count, point, frame, view, accent, open }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const g = canvas.current!.getContext('2d')!
    let live = true
    g.setTransform(SCALE, 0, 0, SCALE, 0, 0)
    g.clearRect(0, 0, MAP_W, MAP_H)
    g.fillStyle = 'rgb(255 255 255 / .17)'
    g.fill(new Path2D(LAND))
    if (point) {
      const [x, y] = [point.lon + 180, 90 - point.lat]
      const ring = (r: number, alpha: number) => {
        g.globalAlpha = alpha
        g.beginPath()
        g.arc(x, y, r, 0, Math.PI * 2)
        g.fill()
      }
      g.fillStyle = accent
      // Wide enough to be seen around the feet of what stands on it.
      ring(24, 0.16)
      ring(15, 0.24)
      ring(2.6, 1)
      g.globalAlpha = 1
    }
    if (!tiles) return
    // The marks are recoloured with the object's own accent, then laid over the land.
    Promise.all(tiles.map((src) => loadImage(src).catch(() => null))).then((images) => {
      if (!live) return
      const marks = document.createElement('canvas')
      marks.width = MAP_W * SCALE
      marks.height = 180 * SCALE
      const m = marks.getContext('2d')!
      images.forEach((image, i) => image && m.drawImage(image, i * 180 * SCALE, 0, 180 * SCALE, 180 * SCALE))
      m.globalCompositeOperation = 'source-in'
      m.fillStyle = accent
      m.fillRect(0, 0, marks.width, marks.height)
      g.globalAlpha = 0.85
      g.drawImage(marks, 0, 0, MAP_W, 180)
      g.globalAlpha = 1
    })
    return () => { live = false }
  }, [tiles, point, accent])

  const width = frame.narrow ? view.w * 1.3 : Math.min(view.w * 0.86, (view.h - 190) * (MAP_W / MAP_H))
  const height = width * (MAP_H / MAP_W)
  const ground = frame.object.y + frame.object.h
  // Flat, its middle sits just under the feet. Upright, it fills the space above the footer.
  // Something with one place stands on it, so the map is moved under its feet. FLAT is the cosine of the tilt.
  const [dx, dy] = point && !open ? [(0.5 - (point.lon + 180) / MAP_W) * width, (0.5 - (90 - point.lat) / MAP_H) * height * FLAT] : [0, 0]
  const y = open ? (view.h - height) / 2 - 16 : ground - height / 2 + height * 0.02
  return (
    <div className={`territory ${open ? 'open' : ''}`} data-fact="stage" tabIndex={0} role="img"
      aria-label={point ? `World map showing ${point.name ?? 'where it stands'}` : count ? `World map of ${count.toLocaleString('en')} recorded sightings` : 'World map of recorded sightings'}
      style={{ width, height, transform: `translate(${(view.w - width) / 2 + dx}px, ${y + dy}px) perspective(1100px) rotateX(${open ? 0 : 72}deg)` }}>
      <canvas ref={canvas} width={MAP_W * SCALE} height={MAP_H * SCALE} />
    </div>
  )
}

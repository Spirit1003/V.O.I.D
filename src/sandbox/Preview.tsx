import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { mouseGaze } from '../attention/gaze.ts'
import type { Archetype } from '../intel/archetypes.ts'
import type { Plan } from '../intel/compose.ts'
import type { Formula } from '../intel/score.ts'
import type { Look } from '../session.ts'
import { Knowledge } from '../ui/Knowledge.tsx'
import { Lifted, type Target } from '../ui/World.tsx'
import { blankSubject, pictureSubject, type Subject } from '../vision/subject.ts'
import { canvasFrom, loadImage } from '../world/feed.ts'
import type { Rect, Size } from '../world/mapping.ts'
import type { Dataset } from './samples.ts'

/** The object of a dataset, cut out of its photograph. Without a picture its place stays empty. */
export async function subjectOf({ photo, crop, whole }: Dataset): Promise<{ subject: Subject; found: boolean }> {
  try {
    if (!photo) throw new Error('no picture')
    return { subject: pictureSubject(cropped(canvasFrom(await loadImage(photo)), crop), whole), found: true }
  } catch {
    return { subject: blankSubject(), found: false }
  }
}

function copy(canvas: HTMLCanvasElement) {
  const out = document.createElement('canvas')
  out.width = canvas.width
  out.height = canvas.height
  out.getContext('2d')!.drawImage(canvas, 0, 0)
  return out
}

function cropped(all: HTMLCanvasElement, crop?: Rect) {
  if (!crop) return all
  const out = document.createElement('canvas')
  out.width = Math.round(crop.w * all.width)
  out.height = Math.round(crop.h * all.height)
  out.getContext('2d')!.drawImage(all, crop.x * all.width, crop.y * all.height, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

/** Following something would leave the frozen dataset, so here it does nothing. */
const STILL = { explore: async () => {}, show: async () => {} } as any

interface Props { dataset: Dataset; subject: Subject; archetype: Archetype; formula: Formula; size: Size; onPlan: (plan: Plan, moved: string[]) => void }

/** The real page of the app, only smaller. What works here works there, because it is the same code. */
export function Preview({ dataset, subject: shared, archetype, formula, size, onPlan }: Props) {
  // A canvas can only be in one place, and two previews can stand side by side.
  const subject = useMemo(() => ({ ...shared, cutout: copy(shared.cutout) }), [shared])
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = box.current!
      setScale(Math.min(w / size.w, h / size.h))
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [size])
  const look = useMemo((): Look => ({
    phase: 'known', subject, live: false, where: null, seconds: null, recalled: false, offer: null, asking: false, views: [], figure: dataset.figure, shown: null, from: null, identity: dataset.identity,
    facts: dataset.facts, sources: [], recorded: true, error: null, done: true, named: null, finished: null, depth: 0,
  }), [dataset, subject])
  const [target, setTarget] = useState<Target | null>(null)
  const onFrame = useCallback((rect: Rect, dimmed: boolean, spot: Target['spot']) => setTarget({ rect, dimmed, spot }), [])
  useEffect(() => setTarget(null), [subject])
  return (
    <div className="preview" ref={box}>
      <div className="preview-page" style={{ width: size.w, height: size.h, transform: `translate(-50%, -50%) scale(${scale})` }}>
        {target && <Lifted key={subject.id} subject={subject} target={target} from={null} searching={false} />}
        {scale > 0 && <Knowledge look={look} session={STILL} archetype={archetype} formula={formula} view={size} gaze={mouseGaze} onFrame={onFrame} onPlan={onPlan} />}
      </div>
    </div>
  )
}

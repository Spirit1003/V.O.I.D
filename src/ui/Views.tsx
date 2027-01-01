import { useMemo, useState } from 'react'
import type { View } from '../../shared/types.ts'
import type { Look } from '../session.ts'
import { thumbnail } from '../vision/subject.ts'
import { small } from './useColours.ts'

/** Other pictures of the same thing. Keep looking at one and it takes the object's place. */
export function Views({ look: { subject, views, shown, depth, identity }, open }: { look: Look; open: string | null }) {
  const own = useMemo(() => (subject && subject.cutout.width > 8 ? thumbnail(subject, 160) : null), [subject])
  if (!identity || !views.length) return null
  const mine = depth === 0 && !!subject && subject.cutout.width > 8
  return (
    <div className="views" role="group" aria-label="Pictures of it">
      <ul>
        {own && <Thumb id="view:own" src={own} label={mine ? 'Your picture' : 'First picture'} current={!shown} on={open === 'view:own'} cut />}
        {views.map((v, i) => <Thumb key={v.src} id={`view:${i}`} src={small(v.src)} full={v.src} label={v.caption ?? 'Another picture'} current={shown?.view === v} on={open === `view:${i}`} />)}
      </ul>
      <p>{said(shown?.view, mine, views, open)}</p>
    </div>
  )
}

function said(shown: View | undefined, mine: boolean, views: View[], open: string | null) {
  const at = open?.startsWith('view:') ? views[Number(open.slice(5))] : undefined
  const v = at ?? shown
  if (open === 'view:own' || !v) return <strong>{mine ? 'Your picture' : 'First picture'}</strong>
  return (
    <>
      <strong>{v.caption ?? 'Another picture'}</strong>
      <span>{v.own ? 'Your own frame' : !at && mine && 'Not your own picture. '}{v.href ? <a href={v.href} target="_blank" rel="noreferrer">{v.credit}</a> : v.credit}</span>
    </>
  )
}

function Thumb({ id, src, full, label, current, on, cut }: { id: string; src: string; full?: string; label: string; current: boolean; on: boolean; cut?: boolean }) {
  const [failed, setFailed] = useState(0)
  if (failed > 1) return null
  return (
    <li>
      <button type="button" className={on ? 'on' : ''} data-fact={id} aria-pressed={current} aria-label={label}>
        <img className={cut ? 'cut' : ''} src={failed && full ? full : src} alt="" onError={() => setFailed((n) => (full && full !== src ? n + 1 : 2))} referrerPolicy="no-referrer" />
        <i className="press" />
      </button>
    </li>
  )
}

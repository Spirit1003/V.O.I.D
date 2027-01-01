import { type FormEvent, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { Look, Session } from '../session.ts'
import { ONLINE } from '../place.ts'

/** The name, how sure it is, and a way to put it right. */
export function Title({ look: { identity, error, subject, done, recalled }, session, width, onAgain, children }: { look: Look; session: Pick<Session, 'explore'>; width: number; onAgain?: () => void; children?: ReactNode }) {
  const [correcting, setCorrecting] = useState(false)
  if (!identity) {
    return (
      <div aria-live="polite">
        <h2 className="name waiting">{error ? headline(error.code) : done ? 'Nothing found' : 'Recognising'}</h2>
        {error && <p className="kind">{error.message}</p>}
        {(error || done) && onAgain && !ONLINE && <p className="correct" data-ui><button type="button" onClick={onAgain}>Ask again</button></p>}
        {(error || done) && !ONLINE && <NameIt session={session} label="What is it?" />}
      </div>
    )
  }
  const { name, kind, scientificName, confidence, couldAlsoBe, check, corrected, shownOn } = identity
  const unsure = confidence < 0.6
  const size = name.length <= 10 ? 'xl' : name.length <= 20 ? 'l' : name.length <= 34 ? 'm' : 's'
  // A word is never broken: the longest one has to fit, at about two thirds of its height per letter.
  const fits = Math.floor(width / (Math.max(...name.split(/\s+/).map((w) => w.length)) * 0.66))
  return (
    <div aria-live="polite" key={subject?.id}>
      <h2 className={`name ${size}`} style={{ '--fits': `${fits}px` } as CSSProperties}>{unsure && <span className="unsure">Probably </span>}{name}</h2>
      <p className="kind">
        {kind && kind !== scientificName && <span>{kind} </span>}
        {scientificName && scientificName !== name && <i>{scientificName}</i>}
        {shownOn && <span>on a {shownOn.toLowerCase().replace(/^(an?|the) /, '')}</span>}
      </p>
      {check && (
        <p className="check">
          {check === 'checking' ? 'Taking a second look' : corrected ? `Checked again. At first it looked like ${corrected}` : 'Checked twice'}
        </p>
      )}
      {!check && unsure && subject?.poor && <p className="check">The picture is not clear. Hold it closer and still, then look again.</p>}
      {children}
      {!ONLINE && <div data-ui className="correct">
        {correcting ? (
          <>
            {couldAlsoBe.length > 0 && (
              <p>{couldAlsoBe.map((n) => <button key={n} type="button" onClick={() => session.explore(n)}>{n}</button>)}</p>
            )}
            <NameIt session={session} label="What is it really?" focus />
          </>
        ) : (
          <p>
            <button type="button" onClick={() => setCorrecting(true)}>{(unsure || corrected) && couldAlsoBe[0] ? `Or ${couldAlsoBe[0]}?` : 'Not this?'}</button>
            {done && onAgain && <button type="button" onClick={onAgain}>{recalled ? 'Remembered. Ask again' : 'Ask again'}</button>}
          </p>
        )}
      </div>}
    </div>
  )
}

const headline = (code: string) =>
  ({ online: 'Only in the full version', 'no-key': 'Not named yet', 'bad-key': 'Key not accepted', quota: 'Out of free looks', unclear: 'No clear object', unrecognised: 'Not recognised' })[code] ?? 'No answer'

export function NameIt({ session, label, focus }: { session: Pick<Session, 'explore'>; label: string; focus?: boolean }) {
  const [name, setName] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) void session.explore(name.trim())
  }
  return (
    <form className="name-it" data-ui onSubmit={submit}>
      <label>{label}<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Red fox, Moka pot, Nutella" autoFocus={focus} maxLength={120} /></label>
      <button type="submit" disabled={!name.trim()}>Look it up</button>
    </form>
  )
}

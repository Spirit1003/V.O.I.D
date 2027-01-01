import type { Moment, Source } from './types.ts'

/** A year stands alone, or after "in", "since" and the like. Not a price, a rule number, a measure or a lifetime. */
const YEAR = /(?<![\d/.,$€£#-])\b(1[0-9]{3}|20[0-9]{2})\b(?!\s*(?:%|°|[a-z]?g\b|m\b|cm\b|mm\b|km\b|bar\b|ml\b|W\b|V\b|Hz\b|years|people|euros|dollars|copies|parts)|[/.,]\d|s\b)/g
const sentencesOf = (text: string) => text.split(/(?<=[a-z0-9)”"’][.!?])\s+(?=[\p{Lu}])/u)
/** Longer than this is a paragraph, not an event. */
const LONGEST = 190

/** The years a text names, each with the sentence that names it. No model is needed to read a date. */
export function momentsFrom(text: string, source?: Source, now = new Date().getFullYear()): Moment[] {
  const found = sentencesOf(text).flatMap((sentence): Moment[] => {
    // A sentence is told once, at the first year it names. Years in brackets are lifetimes and footnotes.
    const year = [...sentence.replace(/\([^)]*\)/g, (s) => ' '.repeat(s.length)).matchAll(YEAR)].map((m) => Number(m[1])).find((y) => y <= now)
    return year && sentence.length <= LONGEST ? [{ year, text: sentence, source }] : []
  })
  return found.filter((m, i) => found.findIndex((x) => x.year === m.year) === i)
}

/** Too many to read become the first, the last, and those with the most room around them. */
export function thinned(moments: Moment[], most: number): Moment[] {
  const kept = [...moments].sort((a, b) => a.year - b.year)
  while (kept.length > most) {
    let at = 1
    for (let i = 1; i < kept.length - 1; i++) if (kept[i + 1].year - kept[i - 1].year < kept[at + 1].year - kept[at - 1].year) at = i
    kept.splice(at, 1)
  }
  return kept
}

/** Seconds as they are shown on a player: "0:04", "12:30". */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

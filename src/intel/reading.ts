import { TOPICS } from '../../shared/topics.ts'
import type { Fact } from '../../shared/types.ts'

/** What a fact asks of the eye: watched or heard, taken in at a glance, or read. */
export type Reading = 'media' | 'glance' | 'sentence'

/** The most words that are still taken in at a glance. */
export const GLANCE = 8
/** The most words a sentence should have. The model is asked for no more. */
export const SENTENCE = 12

export const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

export function readingOf({ topic, value: v }: Fact): Reading {
  switch (v.shape) {
    case 'video': case 'recordings': case 'media': return 'media'
    case 'tracks': return v.tracks.some((t) => t.preview) ? 'media' : 'glance'
    case 'text': return !TOPICS[topic]?.tells && wordsIn(v.text) <= GLANCE ? 'glance' : 'sentence'
    case 'timeline': return 'sentence'
    // A family tree is a row of names. Everything else in an order is steps to follow.
    case 'sequence': return topic === 'lineage' ? 'glance' : 'sentence'
    default: return 'glance'
  }
}

/** 0 for anything short, 1 for a text twice as long as a sentence should be. */
export const lengthOf = ({ value }: Fact) => (value.shape === 'text' ? Math.min(1, Math.max(0, wordsIn(value.text) / SENTENCE - 1)) : 0)

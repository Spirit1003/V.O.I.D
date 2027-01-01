import type { Fact, Identity } from '../../shared/types.ts'

/** What to tell somebody else, from the facts that were written for telling. */
export function speech({ name, kind }: Identity, facts: Fact[]): string {
  const text = (topic: string) => {
    const value = facts.find((f) => f.topic === topic)?.value
    return value?.shape === 'text' ? value.text : ''
  }
  const mood = facts.find((f) => f.topic === 'mood')?.value
  const warning = mood?.shape === 'level' && mood.note ? `${mood.steps[mood.at]}. ${mood.note}` : ''
  const parts = [`${name}.`, warning, text('simple') || text('summary') || (kind && `${kind}.`), text('analogy'), text('surprise')]
  return parts.filter(Boolean).join(' ')
}

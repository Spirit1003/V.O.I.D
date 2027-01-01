import { expect, it } from 'vitest'
import { openAfter } from '../src/ui/useAttention.ts'

it('waits longer before anything moves than before a text opens', () => {
  for (const id of ['object', 'stage', 'film:play', 'track:Howl', 'view:own', 'peer:Coyote', 'name:Bialetti', 'colour:#ffffff', 'tell:say']) expect(openAfter(id), id).toBeGreaterThan(400)
  // The buttons of an offer appear only after a long look, so they need no second wait.
  for (const id of ['film', 'sounds', 'history', 'part:2', 'moment:1933', 'take:copy']) expect(openAfter(id), id).toBeLessThan(200)
})

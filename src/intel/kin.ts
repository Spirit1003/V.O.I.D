import type { Fact, Identity, Peer } from '../../shared/types.ts'

/**
 * The same neighbours, seen from the one being followed: it leaves the row and the
 * previous subject takes its place. Following can then go on forever, without asking any model.
 */
export function neighboursOf(followed: string, facts: Fact[], previous: Identity, picture: string): Fact | null {
  // A sourced row belongs to its source, which will answer again for the new subject.
  const fact = facts.find((f) => f.value.shape === 'peers' && !f.source && f.value.peers.some((p) => p.name === followed))
  if (!fact || fact.value.shape !== 'peers') return null
  const { peers, self, axis } = fact.value
  const next = peers.find((p) => p.name === followed)!
  const back: Peer = { name: previous.name, image: picture, value: self, wikipediaTitle: previous.wikipediaTitle }
  return { ...fact, value: { shape: 'peers', axis, self: next.value, peers: [back, ...peers.filter((p) => p !== next)] } }
}

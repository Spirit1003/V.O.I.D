import { expect, it, vi } from 'vitest'

it('keeps what was stored under the old name, without replacing anything newer', async () => {
  const kept: Record<string, any> = { 'voi.settings': 'old', 'voi.setup.before': 'was', 'voi.mode': 'old', 'void.mode': 'new', other: 'x' }
  const hidden = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v }, removeItem: (k: string) => { delete kept[k] } }
  for (const [name, value] of Object.entries(hidden)) Object.defineProperty(kept, name, { value, enumerable: false })
  vi.stubGlobal('localStorage', kept)
  await import('../src/renamed.ts')
  expect({ ...kept }).toEqual({ 'void.settings': 'old', 'void.setup.before': 'was', 'void.mode': 'new', other: 'x' })
  vi.unstubAllGlobals()
})

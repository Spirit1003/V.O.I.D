import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { moved } from '../src/place.ts'

it('moves the pictures of a recording along with the app, and nothing else', () => {
  const text = '{"photo":"/demo/a.jpg","tiles":["/sandbox/img/b.png"],"href":"https://x.org/demo/c","note":"in /demo/"}'
  expect(JSON.parse(moved(text, '/V.O.I.D/'))).toEqual({ photo: '/V.O.I.D/demo/a.jpg', tiles: ['/V.O.I.D/sandbox/img/b.png'], href: 'https://x.org/demo/c', note: 'in /demo/' })
  const real = readFileSync('public/demo/fox.json', 'utf8')
  expect(moved(real, '/')).toBe(real)
})

import { expect, it } from 'vitest'
import { isOwnPage, pathIn } from '../server/node-adapter.ts'

it('answers its own page, and a person typing the address', () => {
  expect(isOwnPage({ host: 'localhost:5173', 'sec-fetch-site': 'same-origin' })).toBe(true)
  expect(isOwnPage({ host: '127.0.0.1:5173', 'sec-fetch-site': 'none' })).toBe(true)
  expect(isOwnPage({ host: '[::1]:5173' })).toBe(true)
  expect(isOwnPage({ host: '192.168.1.20:5173' })).toBe(true)
})

it('refuses other websites, also when they pose as this computer', () => {
  expect(isOwnPage({ host: 'localhost:5173', 'sec-fetch-site': 'cross-site' })).toBe(false)
  expect(isOwnPage({ host: 'localhost:5173', 'sec-fetch-site': 'same-site' })).toBe(false)
  expect(isOwnPage({ host: 'evil.example', 'sec-fetch-site': 'same-origin' })).toBe(false)
  expect(isOwnPage({ host: 'localhost.evil.example' })).toBe(false)
  expect(isOwnPage({})).toBe(false)
})

it('survives an address that cannot be read', () => {
  expect(pathIn('/%')).toBeNull()
  expect(pathIn('//')).toBeNull()
  expect(pathIn('/demo/a%20b.jpg')).toBe('/demo/a b.jpg')
})

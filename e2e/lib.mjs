import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'

export const SHOTS = 'e2e/shots'
mkdirSync(SHOTS, { recursive: true })

/** Starts the production server on its own port and stops only that process. It never touches a dev server you have open. */
export async function startServer(port, env = {}) {
  const child = spawn(process.execPath, ['server/start.ts'], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), ...env }, stdio: 'pipe' })
  let log = ''
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 80; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return { url, stop: () => child.kill(), log: () => log }
    await new Promise((r) => setTimeout(r, 150))
  }
  child.kill()
  throw new Error(`The server did not start.\n${log}`)
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' }
/** Serves files the way GitHub Pages does: from a folder, and with nothing else on the site. */
export async function startPages(port, root = 'dist-pages', base = '/V.O.I.D/') {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    const file = path.join(root, pathname === base ? 'index.html' : decodeURIComponent(pathname.slice(base.length)))
    if (!pathname.startsWith(base) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  })
  await new Promise((r) => server.listen(port, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${port}${base}`, stop: () => server.close() }
}

export const launch = (args = []) =>
  chromium.launch({ channel: process.env.VOID_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', ...args] })

/** A page that records every error it sees. */
export async function open(browser, url, { width = 1440, height = 810, ...options } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...options })
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(String(e)))
  // MediaPipe's face model announces itself through the error channel.
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && page.errors.push(m.text()))
  await page.goto(url)
  return page
}

/** Waits for the segmenter's one-time warm-up, so tests measure looking and not loading. */
export const warm = (page) =>
  page.waitForFunction(() => document.documentElement.dataset.segmenter, null, { timeout: 25_000 }).then((h) => h.jsonValue()).then((s) => s === 'ready')

/** Rests the pointer with the small tremor a real hand has. */
export async function gazeAt(page, x, y, ms) {
  await page.mouse.move(x - 60, y - 40, { steps: 3 })
  const end = Date.now() + ms
  for (let i = 0; Date.now() < end; i++) {
    await page.mouse.move(x + Math.sin(i) * 4, y + Math.cos(i * 1.7) * 4)
    await page.waitForTimeout(40)
  }
}

export const phase = (page) => page.evaluate(() => document.querySelector('.world')?.className.replace('world ', '').trim())

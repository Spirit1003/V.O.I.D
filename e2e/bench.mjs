// What following things costs on this computer, on real footage. Run with: npm run bench
// Needs a build. The films are fetched once into .cache/clips. One runs at a time, because they share the graphics chip.
// Takes about 25 seconds a film. Name some to run only those, or "memory" for opening and closing a film again and again.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { launch, open, startServer, warm } from './lib.mjs'

const INTEL = 'https://raw.githubusercontent.com/intel-iot-devkit/sample-videos/master'
const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/transcoded'
/** Different on purpose: something large that turns, small ones that come and go, a crowd in the air, and a camera that moves. */
const CLIPS = {
  'cat.webm': [`${COMMONS}/e/e0/Black_Cat_walking.webm/Black_Cat_walking.webm.480p.vp9.webm`, 'an animal that turns, camera in the hand'],
  'car.mp4': [`${INTEL}/car-detection.mp4`, 'cars seen from above'],
  'bottle.mp4': [`${INTEL}/bottle-detection.mp4`, 'bottles that pass by'],
  'gulls.webm': [`${COMMONS}/6/66/Seagulls_on_Ontario_Lake_01.webm/Seagulls_on_Ontario_Lake_01.webm.480p.vp9.webm`, 'a flock, fast and overlapping'],
}
const SECONDS = 5
const wanted = process.argv.slice(2)

mkdirSync('.cache/clips', { recursive: true })
const server = await startServer(5351, { GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', VISION_PROVIDER: '' })
const browser = await launch(['--enable-precise-memory-info'])
const rows = []
for (const [name, [url, what]] of Object.entries(CLIPS)) {
  if (wanted.length && !wanted.some((w) => name.includes(w))) continue
  const file = `.cache/clips/${name}`
  if (!existsSync(file)) {
    const res = await fetch(url, { headers: { 'user-agent': 'void-benchmark/1.0' } }).catch(() => null)
    if (!res?.ok) { console.log(`${name} could not be fetched: ${res?.status ?? 'no connection'}`); continue }
    writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  }
  const page = await open(browser, server.url)
  await warm(page)
  await page.locator('input[type=file]').first().setInputFiles(file)
  await page.locator('.player').waitFor({ timeout: 15_000 })
  await page.waitForFunction(() => document.documentElement.dataset.watcher, null, { timeout: 30_000 })
  // It is only studied while it stands still.
  await page.evaluate(() => document.querySelector('.picture video').pause())
  const began = Date.now()
  await page.waitForFunction(() => voidStudied(), null, { timeout: 40_000 }).catch(() => {})
  const study = (Date.now() - began) / 1000
  // From the start again, now with nothing else going on.
  const seen = await page.evaluate(async (seconds) => {
    const film = document.querySelector('.picture video')
    film.currentTime = 0
    await film.play()
    const before = voidMetrics()
    let [frames, slow, last, changes, largest] = [0, 0, performance.now(), 0, null]
    const end = last + seconds * 1000
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame)
      const now = performance.now()
      frames++
      if (now - last > 50) slow++
      last = now
      const [big] = voidTracks().filter((t) => t.sight === 'moving').sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)
      if (big && largest !== null && big.id !== largest) changes++
      largest = big?.id ?? largest
    }
    const after = voidMetrics()
    return { ...after, page: frames / seconds, slow, changes, rate: (after.framesFollowed - before.framesFollowed) / seconds, shown: (after.framesShown - before.framesShown) / seconds }
  }, SECONDS)
  rows.push({ film: name, 'page fps': Math.round(seen.page), 'slow frames': seen.slow, 'film fps': Math.round(seen.shown), 'followed fps': Math.round(seen.rate), 'follow ms': seen.follow.typical, 'detect ms': seen.detect?.typical, 'delay ms': seen.delay.typical, 'delay 95%': seen.delay.slow, 'worker %': Math.round(seen.load?.typical), effort: seen.effort, 'heap MB': seen.heapMB, 'study s': Math.round(study), 'largest changed': seen.changes })
  console.log(`\n${name}: ${what}${page.errors.length ? `, errors: ${page.errors}` : ''}`)
  console.table(rows.slice(-1))
  await page.close()
}
if (rows.length > 1) console.table(rows)

if (wanted.includes('memory')) {
  const page = await open(browser, server.url)
  await warm(page)
  const heap = async () => {
    const client = await page.context().newCDPSession(page)
    // Only a snapshot clears away everything. Asking for a collection leaves elements behind that nobody holds.
    await client.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
    const { usedSize } = await client.send('Runtime.getHeapUsage')
    const { metrics } = await client.send('Performance.enable').then(() => client.send('Performance.getMetrics'))
    return { MB: Math.round(usedSize / 1e5) / 10, elements: metrics.find((m) => m.name === 'Nodes').value }
  }
  const round = async () => {
    await page.locator('input[type=file]').first().setInputFiles('e2e/clips/crossing.mp4')
    await page.locator('.player').waitFor({ timeout: 15_000 })
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: 'Close crossing.mp4' }).click()
    await page.locator('.player').waitFor({ state: 'detached' })
    await page.waitForTimeout(150)
  }
  for (let i = 0; i < 2; i++) await round()
  await page.waitForTimeout(500)
  const first = await heap()
  for (let i = 0; i < 8; i++) await round()
  await page.waitForTimeout(500)
  console.log('memory after opening and closing a film 2 times and 10 times:', first, await heap())
}
await browser.close()
server.stop()
process.exit(0)

// End-to-end checks in a real browser. Run with: npm run e2e
// Runs against the production build. Uses installed Chrome; set VOID_BROWSER=msedge for Edge. Screenshots go to e2e/shots.
import assert from 'node:assert/strict'
import { copyFileSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { gazeAt, launch, open, phase, SHOTS, startPages, startServer, warm } from './lib.mjs'
import { startMockGemini } from './mock-gemini.mjs'

const MOKA = [720, 420]
const video = path.resolve(SHOTS, 'camera.mjpeg')
copyFileSync('public/demo/moka.jpg', video)

const gemini = await startMockGemini()
// Set even when empty, so that no real key in .env is ever used.
const none = { GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', VISION_PROVIDER: '' }
const mock = { ...none, GEMINI_API_KEY: 'test-key', GEMINI_BASE_URL: gemini.base }
const [plain, keyed, mistaken, angry, blurred, lab, online] = await Promise.all([
  startServer(5341, none),
  startServer(5342, { ...mock, GEMINI_MODELS: 'busy,steady', GEMINI_CHECK_MODELS: 'steady' }),
  startServer(5343, { ...mock, GEMINI_MODELS: 'wrong', GEMINI_CHECK_MODELS: 'wrong' }),
  startServer(5344, { ...mock, GEMINI_MODELS: 'angry' }),
  startServer(5345, { ...mock, GEMINI_MODELS: 'blur' }),
  // The research build. The others serve what people get.
  startServer(5346, { ...none, DIST: 'dist-sandbox' }),
  startPages(5347),
])
const camera = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`]
const [browser, withCamera] = await Promise.all([launch(), launch(camera)])

async function demo(label = 'Moka pot', { url = plain.url, ...options } = {}) {
  const page = await open(browser, url, options)
  assert.equal(await warm(page), true, 'the segmenter should load')
  await page.getByRole('button', { name: 'Try the demo' }).click()
  if (label !== 'Moka pot') await page.getByRole('button', { name: label, exact: true }).click()
  await page.waitForTimeout(250)
  return page
}
async function look(page, [x, y]) {
  await gazeAt(page, x, y, 2800)
  await page.locator('.knowledge').waitFor({ timeout: 3000 }).catch(async () => {
    await page.screenshot({ path: `${SHOTS}/not-confirmed.png` })
    throw new Error(`the look was not confirmed: phase "${await phase(page)}", gaze "${await page.locator('.world').getAttribute('data-gaze')}"`)
  })
  await page.mouse.move(4, 400)
  await page.waitForTimeout(2400)
}
async function live(url) {
  const page = await open(withCamera, url)
  await warm(page)
  await page.getByRole('button', { name: 'Use my camera' }).click()
  await page.locator('.started').waitFor()
  await page.waitForTimeout(400)
  return page
}
const CROSSING = 'e2e/clips/crossing.mp4'
/** Where the two things in the test film are, on a screen of 1440 by 810. It was made with these formulas. */
const inFilm = { pot: (t) => [(-60 + 170 * t) * 1.125, (330 + 50 * Math.sin(1.6 * t)) * 1.125], jar: (t) => [(1330 - 150 * t) * 1.125, 500 * 1.125] }
async function imported(files, url = keyed.url) {
  const page = await open(browser, url)
  await warm(page)
  await page.locator('input[type=file]').first().setInputFiles(files)
  await page.locator('.started').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(300)
  return page
}
async function film() {
  const page = await imported(CROSSING)
  await page.locator('.player').waitFor({ timeout: 10_000 })
  await page.waitForFunction(() => document.documentElement.dataset.watcher === 'ready', null, { timeout: 30_000 })
  await page.evaluate(() => {
    const v = document.querySelector('.picture video')
    window.film = v
    window.shown = 0
    const next = (_, frame) => { window.shown = frame.mediaTime; v.requestVideoFrameCallback(next) }
    v.requestVideoFrameCallback(next)
  })
  return page
}
const studied = (page) => page.waitForFunction(() => voidStudied(), null, { timeout: 45_000 })
/** Where the pointer is on a control, so that nothing in the picture is looked at. */
const ASIDE = [720, 745]
// It may have ended while it was studied.
const seek = (page, t) => page.evaluate((t) => { film.currentTime = t; return film.play() }, t)
/** Keeps the pointer on something that moves, a little behind and never quite still, as a hand does. */
async function chase(page, what, until, ms = 7000) {
  const end = Date.now() + ms
  const off = []
  while (Date.now() < end) {
    const now = await page.evaluate(() => {
      const r = document.querySelector('.chased.on .whole')?.getBoundingClientRect()
      return { t: shown, world: document.querySelector('.world').className, chase: document.querySelector('.world').dataset.chase, at: r?.width ? r.x + r.width / 2 : null }
    })
    const [x, y] = inFilm[what](now.t)
    if (now.at !== null && now.chase === 'on') off.push(Math.abs(now.at - x))
    if (until(now)) return off.sort((a, b) => a - b)
    await page.mouse.move(x - 12 + Math.sin(Date.now() / 130) * 9, Math.min(y, 610))
    await page.waitForTimeout(25)
  }
  await page.screenshot({ path: `${SHOTS}/not-caught.png` })
  throw new Error(`the ${what} was not caught: "${await phase(page)}"`)
}
const known = ({ world }) => /known/.test(world)
const callsTo = (page) => {
  const seen = []
  page.on('request', (r) => r.url().includes('/api/identify') && seen.push(r.postDataJSON()))
  return seen
}

async function sandbox(data) {
  // A context of its own, so that no check finds what another one stored.
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  const page = await context.newPage()
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(String(e)))
  // Pictures from elsewhere can fail without a connection, and the page then goes on without them.
  page.on('console', (m) => m.type() === 'error' && !/^INFO:|Failed to load resource/.test(m.text()) && page.errors.push(m.text()))
  await page.goto(`${lab.url}/sandbox?data=${data}`)
  await page.locator('.preview .name').waitFor({ timeout: 25_000 })
  await page.waitForTimeout(500)
  return page
}
const scene = (page) => page.locator('.knowledge').getAttribute('data-scene')
const as = async (page, mode) => {
  await page.getByRole('group', { name: 'Look as' }).getByRole('button', { name: mode }).click()
  await page.waitForTimeout(700)
}
const facts = (page) => page.locator('.fact.in h3').allTextContents()

const checks = {
  async 'object: parts are labelled on the object'() {
    const page = await demo()
    await as(page, 'Specialist')
    await look(page, MOKA)
    assert.equal(await scene(page), 'anatomy')
    assert.equal(await page.locator('.name').textContent(), 'Moka pot')
    assert.equal(await page.locator('.parts li').count(), 6)
    assert.ok((await facts(page)).some((f) => f.startsWith('How it works')), 'a film never pushes out what the mode is about')
    return page
  },
  async 'animal: stands on its territory, and the map can be raised'() {
    const page = await demo('Red fox')
    await look(page, [640, 420])
    assert.equal(await scene(page), 'territory')
    await page.mouse.move(720, 690)
    await page.locator('.territory.open').waitFor({ timeout: 2000 })
    await page.mouse.move(4, 400)
    await page.waitForTimeout(900)
    await page.locator('.fact.in', { hasText: 'Surprising' }).hover()
    await page.locator('.fact.on').waitFor({ timeout: 2000 })
    await page.waitForTimeout(300)
    assert.doesNotMatch(await page.locator('.knowledge').textContent(), /not checked against|Estimated by/, 'what est. means is not repeated')
    assert.match(await page.locator('.notes').textContent(), /est\. means estimated\. The AI model behind it can make mistakes/)
    return page
  },
  async 'product: stands among alternatives, and one can be followed and left'() {
    const page = await demo('Nutella')
    await as(page, 'Trader')
    await look(page, [640, 190])
    assert.equal(await scene(page), 'shelf')
    const peer = page.locator('.peer').first()
    const name = (await peer.getAttribute('data-fact')).slice(5)
    const box = await peer.locator('.stand').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForFunction((n) => document.querySelector('.name')?.textContent === n, name, { timeout: 12000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Nutella', null, { timeout: 2000 })
    await page.mouse.move(4, 300)
    await page.keyboard.press('Escape')
    assert.equal(await phase(page), 'look')
    return page
  },
  async 'cancel: leaving, Escape and left click all let go before confirmation'() {
    const page = await demo()
    for (const cancel of [() => page.mouse.move(1200, 300), () => page.keyboard.press('Escape'), () => page.mouse.click(...MOKA)]) {
      await gazeAt(page, ...MOKA, 1250)
      assert.equal(await phase(page), 'hold')
      await cancel()
      await page.waitForTimeout(120)
      assert.equal(await phase(page), 'look')
      await page.mouse.move(300, 700)
      await page.waitForTimeout(100)
    }
    await gazeAt(page, ...MOKA, 1250)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(3000)
    assert.equal(await phase(page), 'look', 'the same spot must not be selected again until the gaze has left it')
    return page
  },
  async 'leaving: clicking empty space exits, clicking a fact does not'() {
    const page = await demo()
    await look(page, MOKA)
    await page.locator('.fact').first().click()
    assert.equal(await phase(page), 'known')
    await page.mouse.click(1300, 700)
    assert.equal(await phase(page), 'look')
    return page
  },
  async 'modes: all five rearrange the same object at once, with no network request'() {
    const page = await demo()
    await look(page, MOKA)
    let requests = 0
    page.on('request', (r) => r.url().startsWith('http') && !/\/demo\/img\//.test(r.url()) && requests++)
    const seen = {}
    for (const mode of ['Explorer', 'Creator', 'Specialist', 'Trader', 'Guide']) {
      await as(page, mode)
      seen[mode] = [await scene(page), ...(await facts(page))]
      await page.waitForTimeout(1100)
      await page.screenshot({ path: `${SHOTS}/mode-${mode.toLowerCase()}.png` })
      const [bar, ...blocks] = await Promise.all([page.locator('.modes'), ...await page.locator('.fact.in').all()].map((b) => b.boundingBox()))
      assert.ok(blocks.length >= 2 && blocks.length <= 7, `${mode} shows ${blocks.length} things: six to read and one to watch are enough`)
      for (const b of blocks) assert.ok(b.y + b.height <= bar.y + 2, `${mode}: a fact runs under the mode bar`)
      assert.match(await page.locator('.caution').textContent(), /Moderate hazard/, `${mode} has to warn`)
    }
    assert.deepEqual(Object.values(seen).map((x) => x[0]), ['plain', 'studio', 'anatomy', 'shelf', 'plain'])
    assert.equal(new Set(Object.values(seen).map((x) => x[1])).size, 5, `each mode should lead differently, saw ${JSON.stringify(seen)}`)
    await page.keyboard.press('1')
    await page.waitForTimeout(700)
    assert.deepEqual([await scene(page), ...(await facts(page))], seen.Explorer, 'going back gives the same view')
    assert.equal(requests, 0)
    return page
  },
  async 'frame: a circle picks out exactly what it surrounds, at the size set by scrolling'() {
    const page = await demo()
    await page.mouse.move(400, 400)
    await page.keyboard.press('f')
    await page.waitForTimeout(150)
    const size = () => page.locator('.lens.circle').boundingBox()
    const before = await size()
    assert.ok(Math.abs(before.width - before.height) < 2 && Math.abs(before.x + before.width / 2 - 400) < 3, `the circle should be round and centred on the gaze, was ${JSON.stringify(before)}`)
    await look(page, [820, 330])
    assert.match(await page.locator('.title').textContent(), /only knows the whole moka pot/, 'a part is not passed off as the whole')
    const cut = await page.locator('.cutout').boundingBox()
    assert.ok(Math.abs(cut.width / cut.height - 1) < 0.03, 'the cutout keeps the shape of the frame')
    await page.keyboard.press('Escape')
    await page.mouse.move(300, 500)
    for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -100)
    await page.mouse.move(400, 400)
    await page.waitForTimeout(150)
    assert.ok((await size()).height > before.height * 2, 'scrolling up makes it larger')
    await look(page, [760, 410])
    assert.equal(await page.locator('.name').textContent(), 'Moka pot')
    return page
  },
  async 'unclear edge: asks before switching to a circle, and takes no for an answer'() {
    const page = await demo()
    const wall = [144, 405]
    await gazeAt(page, ...wall, 1900)
    await page.locator('.question').waitFor({ timeout: 2000 })
    await page.waitForTimeout(1500)
    assert.equal(await phase(page), 'hold asking', 'nothing happens until there is an answer')
    await page.screenshot({ path: `${SHOTS}/question.png` })
    await page.getByRole('button', { name: 'Let go' }).click()
    assert.equal((await phase(page)).trim(), 'look')
    await gazeAt(page, ...wall, 1900)
    await page.getByRole('button', { name: 'Use the circle' }).click()
    await page.locator('.knowledge').waitFor({ timeout: 2000 })
    await page.waitForTimeout(1200)
    const cut = await page.locator('.cutout').boundingBox()
    assert.ok(Math.abs(cut.width / cut.height - 1) < 0.03)
    await page.keyboard.press('Escape')
    await gazeAt(page, ...wall, 1900)
    await page.locator('.question').waitFor({ timeout: 2000 })
    await gazeAt(page, 1100, 200, 4200)
    assert.equal(await page.locator('.question').count(), 0, 'looking elsewhere for a while is an answer too')
    return page
  },
  async 'pictures: another one of the same thing can take the place of your own, and give it back'() {
    const page = await demo()
    await as(page, 'Specialist')
    await look(page, MOKA)
    const thumbs = page.locator('.views button')
    assert.ok(await thumbs.count() >= 4, 'the demo has other pictures')
    const box = () => page.locator('.cutout').boundingBox()
    const own = await box()
    await thumbs.nth(2).click()
    await page.waitForFunction(() => document.querySelectorAll('.views button')[2].getAttribute('aria-pressed') === 'true', null, { timeout: 4000 })
    await page.waitForTimeout(900)
    assert.match(await page.locator('.views p').textContent(), /CC|Public domain|GFDL|FAL/i, 'the maker of the picture is credited')
    assert.notDeepEqual(await box(), own)
    assert.equal(await page.locator('.parts').count(), 0, 'parts must not point at a picture they were not placed on')
    await page.screenshot({ path: `${SHOTS}/pictures-other.png` })
    await thumbs.first().click()
    await page.waitForTimeout(1200)
    assert.equal(await page.locator('.parts li').count(), 6)
    return page
  },
  async 'taking along: a long look at the object or a colour offers it, and looking away withdraws the offer'() {
    const page = await demo()
    await as(page, 'Creator')
    await look(page, MOKA)
    assert.equal(await page.locator('.offer').count(), 0, 'nothing is offered before somebody shows interest')
    const cut = await page.locator('.cutout').boundingBox()
    const middle = [cut.x + cut.width / 2, cut.y + cut.height / 2]
    await gazeAt(page, ...middle, 1000)
    assert.equal(await page.locator('.hold-outline.on').count(), 1, 'the picture answers to a look')
    await page.screenshot({ path: `${SHOTS}/hold-hint.png` })
    assert.equal(await page.locator('.offer').count(), 0, 'a glance is not interest')
    await gazeAt(page, ...middle, 3300)
    await page.locator('.offer').waitFor({ timeout: 1000 })
    await page.screenshot({ path: `${SHOTS}/offer-picture.png` })
    const rest = async (name) => {
      const b = await page.getByRole('button', { name }).boundingBox()
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
    }
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 4000 }), rest('Save')])
    assert.equal(file.suggestedFilename(), 'moka-pot.png')
    const picture = readFileSync(await file.path())
    assert.equal(picture.subarray(1, 4).toString(), 'PNG')
    assert.equal(picture[25], 6, 'the picture has transparency')
    await rest('Copy')
    await page.locator('.offer .choice', { hasText: 'Copied' }).waitFor({ timeout: 4000 })
    // Copying worked without this. Only the check itself has to read.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    assert.deepEqual(await page.evaluate(async () => (await navigator.clipboard.read())[0].types), ['image/png'])
    await page.mouse.move(4, 400)
    await page.waitForTimeout(500)
    assert.equal(await page.locator('.offer').count(), 0)
    assert.equal(await phase(page), 'known')
    const swatch = page.locator('.swatches li').nth(1)
    const hex = await swatch.locator('strong').textContent()
    await swatch.locator('.swatch').hover()
    await page.locator('.offer').waitFor({ timeout: 3000 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${SHOTS}/offer-colour.png` })
    await rest(`Copy ${hex}`)
    await page.locator('.offer .choice', { hasText: 'Copied' }).waitFor({ timeout: 4000 })
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), hex)
    return page
  },
  async 'staying: no button leads out of the app, and nothing of the sandbox is in it'() {
    const page = await demo('Red fox')
    await page.getByRole('button', { name: 'Settings' }).click()
    assert.equal(await page.getByText('sandbox').count(), 0)
    await page.getByRole('button', { name: 'Settings' }).click()
    await look(page, [640, 420])
    for (const mode of ['Explorer', 'Creator', 'Specialist', 'Trader', 'Guide']) {
      await as(page, mode)
      assert.equal(await page.locator('.title a').count(), 0, `${mode} sends people away`)
    }
    await page.screenshot({ path: `${SHOTS}/tell.png` })
    await page.locator('.apis').hover()
    await page.locator('.apis-panel').waitFor({ timeout: 2000 })
    assert.equal(await page.getByText(/sandbox/i).count(), 0)
    await page.goto(`${plain.url}/sandbox`)
    await page.getByRole('button', { name: 'Try the demo' }).waitFor()
    assert.equal(await page.locator('.sandbox').count(), 0)
    assert.equal(await page.title(), 'V.O.I.D')
    return page
  },
  async 'record: its songs can be played, and are measured once heard'() {
    const page = await demo('Nutella')
    await look(page, [1040, 330])
    await page.getByLabel('What is it?').fill('Thriller (album)')
    await page.getByRole('button', { name: 'Look it up' }).click()
    await page.waitForFunction(() => document.querySelector('.knowledge')?.dataset.scene === 'listen', null, { timeout: 15000 })
    const song = page.locator('.songs button', { hasText: 'Billie Jean' })
    await song.hover()
    await page.waitForFunction(() => document.querySelector('.songs .playing')?.textContent.includes('Billie Jean'), null, { timeout: 5000 })
    await page.waitForFunction(() => /11[678] BPM/.test(document.querySelector('.songs .playing')?.textContent ?? ''), null, { timeout: 15_000 })
    await page.waitForFunction(() => Number(document.querySelector('.songs .playing').style.getPropertyValue('--at')) > 0.03, null, { timeout: 5000 })
    assert.equal(await page.locator('.disc.turning').count(), 1)
    await page.screenshot({ path: `${SHOTS}/record-playing.png` })
    await song.click()
    assert.equal(await page.locator('.songs .playing').count(), 0, 'choosing it again stops it')
    return page
  },
  async 'online demo: works from a folder, asks no server, and says what it cannot do'() {
    const page = await open(browser, 'about:blank')
    const astray = []
    page.on('response', (r) => r.url().startsWith('http://127.0.0.1') && (r.status() >= 400 || !r.url().startsWith(online.url)) && astray.push(`${r.status()} ${r.url()}`))
    await page.goto(online.url)
    assert.equal(await warm(page), true, 'the segmenter should load')
    await page.getByText('only knows its own eleven pictures').waitFor()
    await page.getByRole('button', { name: 'Try the demo' }).click()
    for (const [label, name] of [['Red fox', 'Red fox'], ['Wolf', 'Wolf'], ['Moka pot', 'Moka pot']]) {
      await page.getByRole('button', { name: label, exact: true }).click()
      await page.waitForTimeout(300)
      await look(page, MOKA)
      assert.equal(await page.locator('.name').textContent(), name)
      assert.equal(await page.getByRole('button', { name: 'Not this?' }).count(), 0, 'no name can be looked up')
      if (label !== 'Moka pot') await page.keyboard.press('Escape')
    }
    await page.screenshot({ path: `${SHOTS}/online.png` })
    await page.locator('[data-fact^="peer:"]:not([inert] *)').first().click()
    await page.getByText('Only in the full version').waitFor({ timeout: 4000 })
    assert.equal(await page.locator('.name-it').count(), 0)
    await page.keyboard.press('Escape')
    await page.getByText('Alfonso Bialetti').first().waitFor({ timeout: 3000 })
    await page.keyboard.press('Escape')
    // The worker finds its own files too.
    await page.locator('input[type=file]').first().setInputFiles(CROSSING)
    await page.waitForFunction(() => document.documentElement.dataset.watcher === 'ready', null, { timeout: 30_000 })
    assert.deepEqual(astray, [], 'nothing is asked for outside the folder')
    return page
  },
  async 'demo: works with no connection'() {
    const page = await demo('Red fox')
    const outside = (u) => !u.href.startsWith(plain.url) && u.protocol.startsWith('http')
    await page.route(outside, (r) => r.abort())
    await page.route('**/api/**', (r) => r.abort())
    await look(page, [640, 420])
    assert.equal(await scene(page), 'territory')
    page.errors = page.errors.filter((e) => !/ERR_FAILED/.test(e))
    return page
  },
  async 'unknown thing: says so, and accepts a name'() {
    const page = await demo('Nutella')
    await look(page, [1040, 330])
    assert.equal(await page.locator('.name').textContent(), 'Not recognised')
    await page.getByLabel('What is it?').fill('Great white shark')
    await page.getByRole('button', { name: 'Look it up' }).click()
    await page.waitForFunction(() => document.querySelector('.knowledge')?.dataset.scene === 'territory', null, { timeout: 15000 })
    assert.equal(await page.locator('.name').textContent(), 'Great white shark')
    return page
  },
  async 'phone: one column, below the object'() {
    const page = await demo('Red fox', { width: 390, height: 800 })
    await look(page, [195, 400])
    const cut = await page.locator('.cutout').boundingBox()
    const title = await page.locator('.block.title').boundingBox()
    assert.ok(title.y >= cut.y + cut.height, 'the title should start below the object')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling')
    return page
  },
  async 'camera without a key: isolates the object and asks for its name'() {
    const page = await live(plain.url)
    await look(page, MOKA)
    assert.equal(await page.locator('.name').textContent(), 'Not named yet')
    assert.equal(await page.locator('.name-it').count(), 1)
    page.errors = []
    return page
  },
  async 'camera with a key: streams, falls back on quota, and places parts on the object'() {
    const page = await live(keyed.url)
    await as(page, 'Specialist')
    await look(page, MOKA)
    await page.waitForFunction(() => document.querySelector('.knowledge')?.dataset.scene === 'anatomy', null, { timeout: 6000 })
    assert.equal(await page.locator('.name').textContent(), 'Moka pot')
    const seen = gemini.seen.filter((s) => ['busy', 'steady'].includes(s.model))
    assert.deepEqual(seen.map((s) => s.model), ['busy', 'steady'], 'exactly one attempt per model')
    const { key, body } = seen[1]
    assert.equal(key, 'test-key')
    const [image, prompt] = body.contents[0].parts
    assert.ok(image.inlineData.data.length < 160_000, `the crop should be small, was ${image.inlineData.data.length}`)
    assert.match(prompt.text, /In this order:\nSpecialist/)
    const cut = await page.locator('.cutout').boundingBox()
    for (const dot of await page.locator('.leaders circle').all()) {
      const b = await dot.boundingBox()
      assert.ok(b.x > cut.x - 8 && b.x < cut.x + cut.width + 8 && b.y > cut.y - 8 && b.y < cut.y + cut.height + 8, 'each dot should sit on the object')
    }
    const services = await page.locator('.apis').textContent()
    assert.match(services, /Busy failed: limit reached/, 'a model that gave up is shown with its reason')
    assert.match(services, /Steady/)
    assert.ok(services.indexOf('Busy') < services.indexOf('Steady'), 'trouble comes first')
    await page.locator('.apis').hover()
    await page.locator('.apis-panel').waitFor({ timeout: 2000 })
    assert.match(await page.locator('.apis-panel').textContent(), /Wikipedia.*What it is/)
    assert.match(await page.locator('.apis-panel').textContent(), /2 AI calls, 1,800 tokens read and 750 written\. Named after \d+\.\d s, complete after/, 'the look says what it cost')
    await page.screenshot({ path: `${SHOTS}/services.png` })
    await page.mouse.move(4, 300)
    const names = await facts(page)
    assert.ok(names.some((n) => n.startsWith('Hazards')), `a serious hazard must be visible, saw ${names}`)
    return page
  },
  async 'second look: replaces a wrong name with everything said about it, and shows neighbours'() {
    const page = await live(mistaken.url)
    await as(page, 'Trader')
    await look(page, MOKA)
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Moka pot', null, { timeout: 8000 })
    assert.match(await page.locator('.check').textContent(), /At first it looked like Samovar/)
    await page.waitForTimeout(1500)
    assert.doesNotMatch(await page.locator('.knowledge').textContent(), /Only true of a samovar/)
    await page.locator('.knowledge [data-fact^="peer:"] img:not([hidden])').first().waitFor({ timeout: 10_000 })
    const peer = page.locator('.knowledge [data-fact="peer:French press"] .stand')
    await peer.hover()
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'French press', null, { timeout: 8000 })
    await page.locator('[data-fact="peer:Moka pot"] img:not([hidden])').waitFor({ timeout: 4000 })
    await as(page, 'Guide')
    await page.locator('.fact.in', { hasText: 'Steeps, then you push.' }).waitFor({ timeout: 6000 })
    return page
  },
  async 'angry person: every mode warns first, and a cut-off view gets the shape of its kind'() {
    const page = await live(angry.url)
    await page.mouse.move(400, 400)
    await page.keyboard.press('f')
    await look(page, MOKA)
    for (const mode of ['Trader', 'Guide', 'Specialist']) {
      await as(page, mode)
      const [lead] = await page.locator('.fact.in').allTextContents()
      assert.match(lead, /^Mood est\.Angry.*Raised fist, lowered brows\. Keep your distance/, `${mode} should lead with the warning, but led with "${lead}"`)
    }
    await page.locator('.size[data-form="figure"]').waitFor({ timeout: 8000 })
    await page.screenshot({ path: `${SHOTS}/angry.png` })
    return page
  },
  async 'nothing clear: says so and invents nothing'() {
    const page = await live(blurred.url)
    await look(page, MOKA)
    assert.equal(await page.locator('.name').textContent(), 'No clear object')
    assert.match(await page.locator('.title .kind').textContent(), /I can make out a pale, soft shape/)
    assert.equal(await page.locator('.fact').count(), 0)
    return page
  },
  async 'eyes: calibrate, choose an object and press a button without touching anything'() {
    const page = await open(browser, 'about:blank')
    // A portrait whose position follows the gaze. The real face model has to find it and learn the relation.
    await page.addInitScript((face) => {
      window.__look = { x: 0.5, y: 0.5 }
      navigator.mediaDevices.getUserMedia = async () => {
        const image = new Image()
        image.src = face
        await image.decode()
        const c = Object.assign(document.createElement('canvas'), { width: 960, height: 540 })
        const g = c.getContext('2d')
        setInterval(() => {
          const dot = document.querySelector('.dot')
          const at = dot ? { x: parseFloat(dot.style.left) / 100, y: parseFloat(dot.style.top) / 100 } : window.__look
          g.fillStyle = '#567'
          g.fillRect(0, 0, 960, 540)
          if (at) g.drawImage(image, 480 - image.width * 0.4 + (at.x - 0.5) * 260, 20 + (at.y - 0.5) * 90, image.width * 0.8, image.height * 0.8)
        }, 33)
        return c.captureStream(30)
      }
    }, `data:image/jpeg;base64,${readFileSync('e2e/face.jpg').toString('base64')}`)
    await page.goto(plain.url)
    await warm(page)
    await page.getByRole('button', { name: 'Try the demo' }).click()
    await as(page, 'Specialist')
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByLabel('Eyes').click()
    await page.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 25_000 })
    await page.locator('.dot').waitFor()
    await page.screenshot({ path: `${SHOTS}/eyes-dot.png` })
    const use = page.getByRole('button', { name: 'Use my eyes' })
    await use.waitFor({ timeout: 60_000 })
    const error = Number(/about (\d+) pixels/.exec(await page.locator('.eye-card').textContent())[1])
    console.log(`      eye calibration error in the test: ${error} px`)
    assert.ok(error < 110, `the gaze should be learned, was off by ${error} px`)
    await use.click()
    const lookAt = (x, y) => page.evaluate((p) => { window.__look = p }, { x: x / 1440, y: y / 810 })
    await lookAt(...MOKA)
    await page.locator('.knowledge').waitFor({ timeout: 12_000 })
    await page.waitForTimeout(1800)
    assert.equal(await page.locator('.name').textContent(), 'Moka pot')
    const fact = await page.locator('.parts li').nth(2).boundingBox()
    await lookAt(fact.x + fact.width / 2, fact.y + fact.height / 2)
    await page.locator('.parts li.on').waitFor({ timeout: 4000 })
    await page.screenshot({ path: `${SHOTS}/eyes-reading.png` })
    const leave = await page.locator('.leave').boundingBox()
    await lookAt(leave.x + leave.width / 2, leave.y + leave.height / 2)
    await page.waitForFunction(() => document.querySelector('.world').classList.contains('look'), null, { timeout: 8000 })
    await page.evaluate(() => { window.__look = null })
    await page.waitForFunction(() => document.querySelector('.world').dataset.gaze === 'away', null, { timeout: 4000 })
    return page
  },
  async 'sandbox: every sample draws a page for each archetype'() {
    const page = await sandbox('album')
    const scenes = {}
    for (const id of ['album', 'animal', 'perfume', 'camera', 'food', 'chemical', 'building', 'antique', 'unknown']) {
      await page.locator('.sandbox header select').first().selectOption(id)
      await page.waitForFunction((id) => document.querySelector('.sandbox header select').value === id, id)
      await page.locator('.preview .name').waitFor()
      scenes[id] = []
      for (const viewer of ['explorer', 'creator', 'specialist', 'trader', 'guide']) {
        await page.locator('.sandbox header select').nth(1).selectOption(viewer)
        await page.waitForTimeout(220)
        scenes[id].push(await scene(page))
        const piled = await page.evaluate(() => {
          const seen = [...document.querySelectorAll('.preview .list li, .preview .ticks li')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0)
          return seen.some((a, i) => seen.some((b, j) => j > i && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3))
        })
        assert.equal(piled, false, `${id} as ${viewer}: words lie on top of each other`)
        assert.ok(await page.locator('.preview .fact.in').count() >= 2, `${id} as ${viewer} should show something`)
        assert.ok(await page.locator('.decision').count() >= 18, 'every widget has a reason')
      }
    }
    console.log(`      ${Object.entries(scenes).map(([id, s]) => `${id}: ${s.join(' ')}`).join('\n      ')}`)
    assert.ok(new Set(Object.values(scenes).flat()).size >= 6, 'the samples should reach nearly every scene')
    return page
  },
  async 'formula: a changed weight rearranges the preview at once, with no request'() {
    const page = await sandbox('building')
    let requests = 0
    page.on('request', (r) => r.url().includes('/api/') && requests++)
    const order = () => page.locator('.decision summary').allTextContents()
    const before = await order()
    await page.getByRole('tab', { name: 'Formula' }).click()
    const set = async (label, value) => page.getByLabel(`${label}, as a number`).first().fill(String(value))
    const started = Date.now()
    await set('Gate', 0)
    await page.waitForFunction((was) => [...document.querySelectorAll('.decision summary')].map((e) => e.textContent).join() !== was, before.join(), { timeout: 1000 })
    console.log(`      preview followed the formula after ${Date.now() - started} ms`)
    for (const name of ['M  Relevance to the archetype', 'O  Fit with the object', 'E  Evidence', 'I  Interaction', 'F  Freshness', 'P  Personal preference']) await set(name, 0)
    await page.getByText('At least one weight has to be above 0').waitFor({ timeout: 1000 })
    assert.ok(await page.locator('.preview .fact.in').count() > 0, 'a broken formula leaves the page as it was')
    await page.getByRole('button', { name: 'Use in V.O.I.D' }).click()
    assert.equal(await page.getByRole('button', { name: 'Use it' }).isDisabled(), true, 'and cannot reach the app')
    await page.getByRole('button', { name: 'Not yet' }).click()
    await page.getByRole('button', { name: 'Default', exact: true }).click()
    await page.waitForTimeout(300)
    assert.deepEqual(await order(), before)
    assert.equal(requests, 0)
    return page
  },
  async 'archetype: made in the sandbox, it reaches the app only when promoted'() {
    const page = await sandbox('animal')
    const names = async () => {
      const app = await page.context().newPage()
      await app.goto(lab.url)
      await app.getByRole('button', { name: 'Try the demo' }).click()
      await app.locator('.modes button b').first().waitFor()
      const all = await app.locator('.modes button b').allTextContents()
      await app.close()
      return all
    }
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill('Listener')
    await page.getByLabel('Sound, as a number').fill('1')
    await page.getByLabel('Places, as a number').fill('0')
    await page.waitForTimeout(500)
    assert.notEqual(await scene(page), 'territory', 'somebody who does not care about places gets no map')
    assert.deepEqual(await names(), ['Explorer', 'Creator', 'Specialist', 'Trader', 'Guide'], 'the app knows nothing of it')
    await page.getByRole('button', { name: 'Use in V.O.I.D' }).click()
    assert.match(await page.getByRole('dialog').textContent(), /“Listener” is added/)
    await page.screenshot({ path: `${SHOTS}/promote.png` })
    await page.getByRole('button', { name: 'Use it' }).click()
    assert.deepEqual(await names(), ['Explorer', 'Creator', 'Specialist', 'Trader', 'Guide', 'Listener'])
    const app = await page.context().newPage()
    await app.setViewportSize({ width: 1440, height: 810 })
    await app.goto(lab.url)
    await warm(app)
    await app.getByRole('button', { name: 'Try the demo' }).click()
    await app.getByRole('button', { name: 'Red fox', exact: true }).click()
    await app.keyboard.press('6')
    await look(app, [640, 420])
    assert.notEqual(await scene(app), 'territory', 'in the app it decides too')
    await app.screenshot({ path: `${SHOTS}/own-archetype.png` })
    const [bar, note, ...beside] = await Promise.all(['.modes', '.notes', '.apis'].map((s) => app.locator(s).boundingBox()))
    for (const box of beside) assert.ok(box.x + box.width <= bar.x || box.x >= bar.x + bar.width, 'a wider bar covers nothing beside it')
    assert.ok(note.y >= bar.y + bar.height && note.y + note.height <= 810, 'what est. means stands under the archetypes')
    await app.close()
    await page.getByRole('tab', { name: 'Saved' }).click()
    await page.getByRole('button', { name: 'What it used before' }).click()
    await page.getByRole('button', { name: 'Use in V.O.I.D' }).click()
    await page.getByRole('button', { name: 'Use it' }).click()
    assert.equal((await names()).length, 5, 'a promotion can be taken back')
    return page
  },
  async 'freeze: a look can be taken to the sandbox as it is'() {
    const page = await demo('Red fox', { url: lab.url })
    await look(page, [640, 420])
    await page.locator('.apis').hover()
    await page.getByRole('button', { name: 'Freeze this look' }).click({ timeout: 3000 })
    await page.getByRole('link', { name: 'Open it in the sandbox' }).click()
    await page.locator('.preview .name').waitFor({ timeout: 25_000 })
    assert.equal(await page.locator('.preview .name').textContent(), 'Red fox')
    assert.equal(await scene(page), 'territory')
    return page
  },
  async 'film and sound: sound plays on until it is looked at again, and a film that holds somebody grows'() {
    const page = await demo('Red fox')
    await look(page, [640, 420])
    const away = async () => {
      await page.mouse.move(4, 400)
      await page.waitForTimeout(1500)
    }
    await page.screenshot({ path: `${SHOTS}/sound-rest.png` })
    await page.locator('.fact.in .sounds button').first().hover()
    await page.waitForTimeout(250)
    assert.equal(await page.locator('.sounds .on').count(), 0, 'passing over it sets nothing in motion')
    await away()
    await page.locator('.fact.in .sounds button').first().hover()
    await page.locator('.sounds .playing').waitFor({ timeout: 8000 })
    await page.waitForFunction(() => document.querySelector('.sounds .heard'), null, { timeout: 8000 })
    await page.screenshot({ path: `${SHOTS}/sound.png` })
    await away()
    assert.equal(await page.locator('.sounds .playing').count(), 1, 'sound goes on, because nobody listens with their eyes')
    await page.locator('.fact.in .sounds button').first().hover()
    await page.locator('.sounds .ending.playing').waitFor({ timeout: 2000 })
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${SHOTS}/sound-ending.png` })
    await page.waitForFunction(() => !document.querySelector('.sounds .playing'), null, { timeout: 3000 })
    await away()
    await page.locator('.fact.in .sounds button').first().click()
    await page.locator('.sounds .playing').waitFor({ timeout: 8000 })
    assert.equal(await page.locator('.sounds .ending').count(), 0, 'the click that starts it is not a look back')
    await page.mouse.move(4, 400)
    await as(page, 'Guide')
    assert.equal(await page.locator('.fact.in .sounds').count(), 0, 'one thing to watch or hear at a time')
    // Stands in for the voice of the system, which a test machine may not have.
    await page.evaluate(() => { window.speechSynthesis.speak = () => {} })
    const say = page.locator('.choice').first()
    await say.hover()
    await page.locator('.choice.playing').waitFor({ timeout: 3000 })
    await away()
    assert.equal(await say.textContent(), 'Speaking')
    await say.hover()
    await page.locator('.choice.ending.playing').waitFor({ timeout: 2000 })
    await page.waitForFunction(() => !document.querySelector('.choice.playing'), null, { timeout: 3000 })
    await away()
    const film = page.locator('.fact.in .film')
    const small = await film.boundingBox()
    const running = () => page.evaluate(() => [...document.querySelectorAll('.film video')].filter((v) => !v.paused).length)
    await film.hover()
    await page.waitForFunction(() => document.querySelector('.film.playing video')?.currentTime > 0.2, null, { timeout: 15_000 })
    await page.locator('.film.large').waitFor({ timeout: 5000 })
    await page.waitForTimeout(1100)
    await page.screenshot({ path: `${SHOTS}/film.png` })
    const large = await film.boundingBox()
    assert.equal(await running(), 1, 'a copy kept for measuring must not play along')
    assert.ok(large.width > small.width * 1.6, `the film should grow, went from ${small.width} to ${large.width}`)
    assert.ok(large.x >= 0 && large.y >= 0 && large.x + large.width <= 1440 && large.y + large.height <= 712, 'all of it is in view, above the modes')
    // The mouse is allowed to wander over all of the larger film.
    await page.mouse.move(large.x + large.width - 20, large.y + 20, { steps: 5 })
    await page.waitForTimeout(600)
    assert.equal(await page.locator('.film.playing').count(), 1)
    const video = await page.locator('.film.playing video').elementHandle()
    await away()
    assert.equal(await video.evaluate((v) => v.paused), true, 'looking away stops the film')
    if (await film.count()) assert.ok(Math.abs((await film.boundingBox()).width - small.width) < 4, 'and gives its room back')
    return page
  },
  async 'stall: a browser that was busy for a second still picks up what is looked at'() {
    const page = await demo()
    await page.mouse.move(700, 400)
    await page.mouse.move(...MOKA)
    await page.waitForFunction(() => document.querySelector('.world').dataset.gaze === 'notice')
    await page.evaluate(() => { const end = performance.now() + 1100; while (performance.now() < end); })
    await gazeAt(page, ...MOKA, 1600)
    await page.locator('.knowledge').waitFor({ timeout: 3000 })
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Moka pot', null, { timeout: 4000 })
    return page
  },
  async 'demo samples: every one can be picked up and is named'() {
    const page = await demo()
    const problems = []
    for (const [label, spot] of [['Leica M3', [720, 560]], ['Wolf', [690, 400]], ['Eiffel Tower', [715, 520]], ['Chanel No. 5', [720, 600]], ['Aspirin', [720, 400]], ['Penny Black', [720, 405]], ['Handmade vase', [720, 480]], ['Kind of Blue', [720, 405]]]) {
      await page.getByRole('navigation').getByRole('button', { name: label, exact: true }).click()
      await page.waitForFunction((l) => document.querySelector('.feeds [aria-pressed="true"]')?.textContent === l, label)
      await gazeAt(page, ...spot, 2700)
      await page.waitForTimeout(1500)
      const name = await page.locator('.name').textContent({ timeout: 500 }).catch(() => 'nothing')
      await page.screenshot({ path: `${SHOTS}/sample-${label.replace(/\W+/g, '-')}.png` })
      if (!name.toLowerCase().includes(label.split(' ').at(-1).toLowerCase())) problems.push(`${label}: ${name}, ${await phase(page)}`)
      await page.mouse.move(4, 700)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
      if (await phase(page) !== 'look') await page.keyboard.press('Escape')
    }
    assert.deepEqual(problems, [])
    return page
  },
  async 'correcting: "Not this?" opens a field instead of closing the look'() {
    const page = await demo()
    await look(page, MOKA)
    await page.getByRole('button', { name: 'Not this?' }).click()
    await page.getByLabel('What is it really?').waitFor({ timeout: 2000 })
    assert.equal(await phase(page), 'known')
    return page
  },
  async 'moving: a look stays with its object, its outline stays on it, and the film waits meanwhile'() {
    const page = await film()
    await studied(page)
    const calls = callsTo(page)
    await seek(page, 1.2)
    const off = await chase(page, 'pot', known)
    const typical = off[off.length >> 1]
    console.log(`      the outline was typically ${Math.round(typical)} px beside the truth, and ${Math.round(off[Math.floor(off.length * 0.95)])} px at worst`)
    assert.ok(typical < 30, `the outline should stay on the object, was ${typical} px beside it`)
    await page.mouse.move(4, 400)
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Moka pot', null, { timeout: 6000 })
    await page.waitForTimeout(900)
    const cut = await page.locator('.cutout').boundingBox()
    assert.ok(Math.abs(cut.width / cut.height - 254 / 300) < 0.12, `the whole pot is lifted out, was ${JSON.stringify(cut)}`)
    assert.equal(calls.length, 1, 'one request, however long it was followed')
    assert.ok(calls[0].image.length < 160_000 && (calls[0].more ?? []).length <= 2, 'only cut-outs are sent')
    const stopped = await page.evaluate(() => [film.paused, film.currentTime])
    assert.equal(stopped[0], true)
    await page.screenshot({ path: `${SHOTS}/moving-known.png` })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const now = await page.evaluate(() => [film.paused, film.currentTime])
    assert.ok(!now[0] && now[1] - stopped[1] < 1, 'the film goes on from where it waited')
    // Looking at the same thing again.
    await page.waitForFunction(() => document.querySelector('.known-names')?.textContent.includes('Moka pot'), null, { timeout: 20_000 })
    await seek(page, 2)
    await chase(page, 'pot', known)
    assert.equal(await page.locator('.name').textContent(), 'Moka pot')
    assert.equal(calls.length, 1, 'what is known already is not asked again')
    await page.getByRole('button', { name: 'Ask again' }).click()
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Moka pot', null, { timeout: 6000 })
    assert.equal(calls.length, 2, 'unless somebody wants it')
    return page
  },
  async 'live: something that moves in front of a camera is followed, lifted out and asked about once'() {
    const page = await open(browser, 'about:blank')
    // The test film, played by a camera.
    await page.addInitScript((bytes) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const v = Object.assign(document.createElement('video'), { muted: true, loop: true, src: URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], { type: 'video/mp4' })) })
        window.film = v
        window.shown = 0
        const next = (_, frame) => { window.shown = frame.mediaTime; v.requestVideoFrameCallback(next) }
        v.requestVideoFrameCallback(next)
        await v.play()
        return v.captureStream()
      }
    }, readFileSync(CROSSING).toString('base64'))
    await page.goto(keyed.url)
    await warm(page)
    const calls = callsTo(page)
    await page.getByRole('button', { name: 'Use my camera' }).click()
    await page.waitForFunction(() => document.documentElement.dataset.watcher === 'ready', null, { timeout: 30_000 })
    const start = (t) => page.evaluate((t) => { film.currentTime = t; return film.play() }, t)
    await start(1)
    await chase(page, 'pot', known, 6500)
    await page.evaluate(() => film.pause())
    await page.mouse.move(4, 400)
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Moka pot', null, { timeout: 6000 })
    const cut = await page.locator('.cutout').boundingBox()
    assert.ok(Math.abs(cut.width / cut.height - 254 / 300) < 0.14, `the whole pot is lifted out, was ${JSON.stringify(cut)}`)
    assert.equal(calls.length, 1)
    assert.ok(!('seconds' in calls[0]) || calls[0].seconds === null, 'a camera has no timeline')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.world').classList.contains('look'))
    return page
  },
  async 'hidden: waits for something behind a wall, and does not take what is near instead'() {
    const page = await film()
    await studied(page)
    await seek(page, 0.9)
    let lost = false
    await chase(page, 'jar', (now) => {
      if (now.chase === 'lost' && !lost) lost = true
      return known(now)
    }, 8000)
    assert.ok(lost, 'it says so while the jar is out of sight')
    await page.mouse.move(4, 400)
    await page.waitForTimeout(1200)
    const cut = await page.locator('.cutout').boundingBox()
    assert.ok(cut.width / cut.height < 0.82, `the jar is lifted out, and neither the pot nor the wall, was ${JSON.stringify(cut)}`)
    return page
  },
  async 'player: only what is needed, only when it is needed'() {
    const page = await imported('e2e/clips/with-sound.mp4')
    await page.mouse.move(...ASIDE)
    await page.evaluate(() => { window.film = document.querySelector('.picture video') })
    assert.equal(await page.locator('.reel, .strip, .lanes, .trails, .player input').count(), 0, 'no timeline and no trails')
    await page.locator('.player').waitFor({ timeout: 6000 })
    const quiet = () => page.waitForFunction(() => getComputedStyle(document.querySelector('.player')).opacity === '0', null, { timeout: 6000 })
    const shown = () => page.waitForFunction(() => getComputedStyle(document.querySelector('.player')).opacity === '1', null, { timeout: 2000 })
    const paused = (is) => page.waitForFunction((is) => film.paused === is, is, { timeout: 2000 })
    const button = (name) => page.locator('.player').getByRole('button', { name, exact: true })
    // From one side to the other, because staying with something would be a look.
    const wander = async (ms) => { for (let i = 0; i < ms / 120; i++) { await page.mouse.move([80, 1360, 420, 1020, 720][i % 5], [180, 560, 560, 180, 370][i % 5]); await page.waitForTimeout(120) }; await page.mouse.move(...ASIDE) }
    await shown()
    await wander(3200)
    await quiet()
    await page.screenshot({ path: `${SHOTS}/player-quiet.png` })
    await page.mouse.move(720, 640)
    await shown()
    await button('Pause').click()
    await paused(true)
    await wander(3000)
    await shown()
    await page.screenshot({ path: `${SHOTS}/player-paused.png` })
    await button('Play').click()
    await paused(false)
    assert.equal(await page.evaluate(() => film.muted), true, 'nothing sounds unasked')
    await button('Turn sound on').click()
    assert.equal(await page.evaluate(() => film.muted), false)
    await button('Turn sound off').click()
    assert.equal(await page.evaluate(() => film.muted), true)
    // The space bar and the picture itself do the same.
    await page.keyboard.press(' ')
    await paused(true)
    await page.keyboard.press(' ')
    await paused(false)
    await page.mouse.move(500, 300)
    await page.mouse.click(700, 330)
    await paused(true)
    await page.mouse.click(700, 330)
    await paused(false)
    // Pulling the picture aside is no click.
    await page.mouse.move(600, 300)
    await page.mouse.down()
    await page.mouse.move(700, 340, { steps: 4 })
    await page.mouse.up()
    await wander(200)
    assert.equal(await page.evaluate(() => film.paused), false)
    // A film that waits for a look goes on, unless the viewer had stopped it.
    await page.mouse.click(400, 260)
    await paused(true)
    await gazeAt(page, 900, 420, 1300)
    assert.match(await phase(page), /hold/, 'a stopped film can be looked at')
    await page.mouse.move(...ASIDE)
    await page.waitForTimeout(400)
    assert.equal(await phase(page), 'look')
    assert.equal(await page.evaluate(() => film.paused), true, 'it stays stopped after a look')
    // Something that was running when the film was stopped can be looked at like a photo.
    await page.evaluate(() => { film.currentTime = 1; return film.play() })
    await page.waitForFunction(() => film.currentTime > 1.6 && voidTracks().some((t) => t.sight === 'moving' && t.box.y + t.box.h / 2 < 0.74), null, { timeout: 8000 })
    await page.keyboard.press(' ')
    await paused(true)
    const at = await page.evaluate(() => { const [t] = voidTracks().filter((t) => t.box.y + t.box.h / 2 < 0.76).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h); return [(t.box.x + t.box.w / 2) * 1440, (t.box.y + t.box.h / 2) * 810] })
    await gazeAt(page, ...at, 1300)
    assert.match(await phase(page), /^hold(?!.*live)/, 'its own edge is found, and nothing waits for frames that never come')
    await page.mouse.move(...ASIDE)
    return page
  },
  async 'photos: opened, looked at closely, remembered, and closed for good'() {
    const page = await imported(['public/demo/moka.jpg', 'public/demo/fox.jpg'])
    const calls = callsTo(page)
    const picture = () => page.locator('.lean .picture').first().boundingBox()
    assert.match(await page.locator('.hint').textContent(), /stays here.*Only the part you pick is sent to Google Gemini/)
    const whole = await picture()
    await page.mouse.move(720, 420)
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100)
    await page.waitForTimeout(200)
    const closer = await picture()
    assert.ok(closer.width > whole.width * 1.5, 'scrolling goes closer')
    assert.ok(Math.abs((720 - closer.x) / closer.width - (720 - whole.x) / whole.width) < 0.01, 'towards the pointer')
    await page.mouse.down()
    await page.mouse.move(820, 480, { steps: 5 })
    await page.mouse.up()
    await page.waitForTimeout(150)
    assert.ok((await picture()).x > closer.x + 50, 'dragging pulls it')
    await page.keyboard.press('0')
    await page.waitForTimeout(150)
    assert.ok(Math.abs((await picture()).width - whole.width) < 2)
    await page.mouse.move(100, 500)
    await look(page, MOKA)
    await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'Moka pot', null, { timeout: 6000 })
    await page.waitForFunction(() => [...document.querySelectorAll('.correct button')].some((b) => b.textContent === 'Ask again'), null, { timeout: 25_000 })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    assert.equal(await page.locator('.known-names p').textContent(), 'Moka pot', 'what is known keeps its name')
    await page.screenshot({ path: `${SHOTS}/photo-named.png` })
    await look(page, MOKA)
    assert.equal(calls.length, 1, 'a second look costs nothing')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'fox.jpg', exact: true }).click()
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.known-names p').count(), 0, 'names stay with their own picture')
    await page.getByRole('button', { name: 'Close fox.jpg' }).click()
    await page.waitForFunction(() => document.querySelector('.feeds [aria-pressed="true"]')?.textContent === 'Moka pot', null, { timeout: 3000 })
    assert.equal(await page.locator('.opened').count(), 1)
    return page
  },
  async 'files: what cannot be opened says why, and what is closed gives its memory back'() {
    const page = await open(browser, keyed.url)
    await warm(page)
    const input = page.locator('input[type=file]').first()
    const refused = async (file, why) => {
      await input.setInputFiles(file)
      await page.waitForFunction((w) => new RegExp(w).test(document.querySelector('.problem')?.textContent ?? ''), why.source, { timeout: 8000 })
    }
    await refused({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<svg onload="window.ran=1" xmlns="http://www.w3.org/2000/svg"/>') }, /SVG/)
    await refused({ name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftypheic'), Buffer.alloc(40)]) }, /HEIC/)
    await refused({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG'), Buffer.alloc(60)]) }, /damaged/)
    await refused({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: readFileSync(CROSSING).subarray(0, 900) }, /damaged|cannot play/)
    assert.equal(await page.evaluate(() => window.ran), undefined, 'nothing in a file is ever run')
    assert.equal(await page.locator('.started').count(), 0, 'and the page is still where it was')
    await page.evaluate(() => {
      window.addresses = []
      const make = URL.createObjectURL
      URL.createObjectURL = (x) => { const a = make.call(URL, x); addresses.push(a); return a }
    })
    await input.setInputFiles([CROSSING, 'public/demo/moka.jpg'])
    await page.locator('.player').waitFor({ timeout: 10_000 })
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Close crossing.mp4' }).click()
    await page.waitForTimeout(700)
    const left = await page.evaluate(() => Promise.all(addresses.map((a) => fetch(a).then(() => true, () => false))))
    assert.deepEqual(left, [false, false], 'no file is held any longer')
    // The browser reports the damaged files, and the fetches of closed ones, as errors of its own.
    page.errors = page.errors.filter((e) => !/ERR_FILE_NOT_FOUND|Failed to load resource/.test(e))
    return page
  },
  async 'switching: an answer for the old picture never reaches the new one'() {
    const page = await imported('public/demo/moka.jpg')
    const drop = async (path, name, type) => {
      const data = await page.evaluateHandle(([b64, name, type]) => {
        const d = new DataTransfer()
        d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type }))
        return d
      }, [readFileSync(path).toString('base64'), name, type])
      await page.dispatchEvent('.world', 'dragenter', { dataTransfer: data })
      const shown = await page.locator('.drop').count()
      await page.dispatchEvent('.world', 'drop', { dataTransfer: data })
      return shown
    }
    let gone = 0
    page.on('requestfailed', (r) => r.url().includes('/api/identify') && gone++)
    const asked = page.waitForRequest((r) => r.url().includes('/api/identify'))
    const gaze = gazeAt(page, ...MOKA, 1900)
    await asked
    assert.equal(await drop(CROSSING, 'crossing.mp4', 'video/mp4'), 1, 'it shows where to drop')
    await gaze
    // On the modes, so that nothing in the new picture is looked at.
    await page.mouse.move(...ASIDE)
    await page.locator('.player').waitFor({ timeout: 10_000 })
    await page.waitForTimeout(2000)
    assert.equal(await phase(page), 'look')
    assert.equal(await page.locator('.name').count(), 0)
    assert.equal(gone, 1, 'the request was called off')
    await page.getByRole('button', { name: 'Moka pot', exact: true }).click()
    await look(page, MOKA)
    assert.equal(await page.locator('.name').textContent(), 'Moka pot')
    assert.match(await page.locator('.apis').textContent(), /Recorded/, 'the demo works as before afterwards')
    page.errors = page.errors.filter((e) => !/ERR_ABORTED/.test(e))
    return page
  },
  async 'mirrored camera: selects what is under the pointer'() {
    const page = await live(plain.url)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByLabel('Mirror the camera').check()
    await page.getByRole('button', { name: 'Settings' }).click()
    // The spout is left of centre in the photograph, so mirrored it is on the right.
    await gazeAt(page, 720 + (720 - 540), 300, 1500)
    assert.equal(await phase(page), 'hold')
    const path = await page.locator('.world .tracing path').boundingBox()
    assert.ok(path.x < 450 && path.x + path.width > 940, `the outline should cover the mirrored pot, was ${JSON.stringify(path)}`)
    page.errors = []
    return page
  },
}

/** Every film in the folder has to play to its end without a stop, and start again. New ones are picked up from here. */
for (const file of readdirSync('e2e/clips')) checks[`clip ${file}: plays without a stop, ends, and starts again`] = async () => {
  const page = await imported(`e2e/clips/${file}`, plain.url)
  await page.mouse.move(...ASIDE)
  await page.evaluate(() => {
    window.film = document.querySelector('.picture video')
    window.stops = []
    film.addEventListener('waiting', () => stops.push(film.currentTime))
  })
  await page.waitForFunction(() => film.currentTime > Math.min(9, film.duration - 0.3), null, { timeout: 14_000 })
  assert.deepEqual(await page.evaluate(() => stops), [], 'it never waits for its own pictures')
  await page.evaluate(() => { if (film.duration - film.currentTime > 2) film.currentTime = film.duration - 1.5 })
  await page.waitForFunction(() => film.ended, null, { timeout: 6000 })
  await page.screenshot({ path: `${SHOTS}/clip-ended-${file.replace(/\W+/g, '-')}.png` })
  await page.locator('.player').getByRole('button', { name: 'Watch again' }).click()
  await page.waitForFunction(() => !film.paused && film.currentTime > 0.5 && film.currentTime < 4, null, { timeout: 4000 })
  const sounds = await page.locator('.player').getByRole('button', { name: /sound/ }).count()
  assert.equal(sounds, file === 'crossing.mp4' ? 0 : 1, 'sound can only be turned on where there is some')
  return page
}

let failed = 0
const only = process.argv.slice(2)
const chosen = Object.entries(checks).filter(([name]) => !only.length || only.some((text) => name.includes(text)))
/** These measure how well something or somebody is followed, so nothing else may use the graphics chip meanwhile. */
const ALONE = /^((moving|live|hidden|eyes):|clip )/
const alone = chosen.filter(([name]) => ALONE.test(name))
let queue = chosen.filter(([name]) => !ALONE.test(name))
const worker = async () => {
  for (let job; (job = queue.shift()); ) {
    const [name, run] = job
    const started = Date.now()
    let page
    try {
      page = await run()
      assert.deepEqual(page.errors, [], 'no errors in the console')
      console.log(`ok    ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`)
    } catch (error) {
      failed++
      console.log(`FAIL  ${name}\n      ${String(error.message).split('\n').slice(0, 6).join('\n      ')}`)
    }
    await page?.screenshot({ path: `${SHOTS}/${name.split(':')[0].replace(/\W+/g, '-')}.png` }).catch(() => {})
    await page?.close()
  }
}
// Three at a time: more would starve the GPU and turn the dwell timing into a lottery.
await Promise.all([worker(), worker(), worker()])
queue = alone
await worker()
await Promise.all([browser.close(), withCamera.close()])
for (const s of [plain, keyed, mistaken, angry, blurred, lab, online, gemini]) s.stop()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)

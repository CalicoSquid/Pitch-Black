import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
await mkdir('.perf-tools', { recursive: true })
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, channel: process.env.PLAYWRIGHT_CHANNEL, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, serviceWorkers: 'block' })
await context.addInitScript(() => {
  window.__live = 0
  window.__contexts = []
  const Base = AudioContext
  const create = Base.prototype.createBufferSource
  Base.prototype.createBufferSource = function () {
    const source = create.call(this)
    const start = source.start
    source.start = function (...args) {
      window.__live++
      const id = window.__nextSourceId = (window.__nextSourceId ?? 0) + 1
      window.__liveIds = window.__liveIds ?? new Set()
      window.__liveIds.add(id)
      source.addEventListener('ended', () => { window.__live--; window.__liveIds.delete(id) }, { once: true })
      return start.apply(this, args)
    }
    return source
  }
  window.AudioContext = class extends Base { constructor(...args) { super(...args); window.__contexts.push(this) } }
})
const page = await context.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
const cdp = await context.newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
const samples = []
// Mute suspends the audio context to save power. A loop stopped just before
// that cannot report 'ended' until audio time moves again, so "nothing live
// while muted" is the wrong test. Instead: whatever was still pending at mute
// must end as soon as sound resumes. A loop nobody stopped would keep playing.
const pendingAtMute = () => page.evaluate(() => [...(window.__liveIds ?? [])])
const assertDrainedAfterResume = async (pending, label) => {
  await page.waitForTimeout(600)
  const stillLive = await page.evaluate((ids) => ids.filter((id) => window.__liveIds.has(id)), pending)
  assert.deepEqual(stillLive, [], `sources leaked: ${label}`)
}
const click = async (name) => {
  await page.mouse.move(30, 30)
  const button = page.getByRole('button', { name, exact: true })
  // Since the always-on opening, scenes live in the sky picker (the "Sky: …"
  // chip) and the layer toggles under More; open whichever holds the button.
  if (await button.count() === 0) await page.getByRole('button', { name: /^Sky: / }).click({ force: true })
  if (await button.count() === 0) await page.getByRole('button', { name: 'More settings', exact: true }).click({ force: true })
  await button.click({ force: true })
}
try {
  // ?world=black: the old opening (Pure Black, muted).
  await page.goto('http://127.0.0.1:4173/?world=black')
  await click('Black: clear the visible world to pure black')
  await click('Enable nighttime sound')
  for (let cycle = 0; cycle < 12; cycle++) {
    await click('Rain scene')
    await page.waitForTimeout(700)
    await click('Snow scene')
    await page.waitForTimeout(700)
    await click('Toggle storm layer')
    await page.waitForTimeout(300)
    await click('Toggle storm layer')
    await click('Black: clear the visible world to pure black')
    await click('Mute nighttime sound')
    await page.waitForTimeout(4000)
    const pending = await pendingAtMute()
    await click('Enable nighttime sound')
    await assertDrainedAfterResume(pending, `after cycle ${cycle}`)
    if (cycle % 3 === 2) {
      await cdp.send('HeapProfiler.collectGarbage')
      const heap = await cdp.send('Runtime.getHeapUsage')
      samples.push({ cycle, usedMiB: +(heap.usedSize / 1048576).toFixed(2), liveSources: await page.evaluate(() => window.__live) })
      console.log(samples.at(-1))
    }
  }
  // Exercise the actual visibility handlers with synthetic visibility transitions.
  await click('Rain scene')
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(500)
  assert.ok(await page.evaluate(() => window.__contexts.every(c => c.state === 'suspended')))
  await page.evaluate(() => {
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(2000)
  assert.ok(await page.evaluate(() => window.__contexts.every(c => c.state === 'running')))
  await click('Mute nighttime sound')
  await page.waitForTimeout(2000)
  const pendingAtEnd = await pendingAtMute()
  await click('Enable nighttime sound')
  await assertDrainedAfterResume(pendingAtEnd, 'after the final mute')
  assert.deepEqual(errors, [])
  // Post-warmup growth allowance includes engine caches; a leak must not grow per cycle.
  assert.ok(samples.at(-1).usedMiB - samples[0].usedMiB < 8, 'heap grew materially across scene/mute cycles')
  await writeFile('.perf-tools/soak-results.json', JSON.stringify({ cpuThrottle: 4, viewport: '390x844 DPR3', cycles: 12, samples, errors }, null, 2))
  console.log('PASS: 12 scene/mute cycles, background/resume, bounded heap and no leftover sources')
} finally { await browser.close() }

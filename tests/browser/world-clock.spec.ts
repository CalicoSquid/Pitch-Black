import { expect, test, type Page } from 'playwright/test'

// A busy world: rain, storm, fireflies and the moon, so frames visibly change.
const BUSY = '/?world=rain&storm=1&fireflies=1&moon=1'
const FRAME = 1000 / 30

type StepClock = { step: (ms: number) => void; now: () => number }

async function boot(page: Page, url: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  return errors
}

async function step(page: Page, frames: number) {
  await page.evaluate(([count, frame]) => {
    const clock = (window as unknown as { __tqwClock: StepClock }).__tqwClock
    for (let i = 0; i < count; i += 1) clock.step(frame)
  }, [frames, FRAME] as const)
}

test('manual time holds the world still until it is stepped', async ({ page }) => {
  const errors = await boot(page, `${BUSY}&time=manual`)
  await step(page, 60) // two seconds of world, so every layer has drawn
  const before = await page.screenshot()
  await page.waitForTimeout(1_500) // real time passes, world time doesn't
  const held = await page.screenshot()
  expect(held.equals(before)).toBe(true)

  await step(page, 300) // ten seconds of world
  const after = await page.screenshot()
  expect(after.equals(held)).toBe(false)
  expect(errors).toEqual([])
})

test('manual time starts at timeStart, and world time follows the steps exactly', async ({ page }) => {
  const errors = await boot(page, `${BUSY}&time=manual&timeStart=2026-12-13T22:00:00Z`)
  const times = await page.evaluate(([frame]) => {
    const clock = (window as unknown as { __tqwClock: StepClock & { wallNow: () => number } }).__tqwClock
    const startWall = clock.wallNow()
    const startNow = clock.now()
    for (let i = 0; i < 900; i += 1) clock.step(frame)
    return { startWall, wallMoved: clock.wallNow() - startWall, nowMoved: clock.now() - startNow }
  }, [FRAME] as const)
  expect(new Date(times.startWall).toISOString()).toBe('2026-12-13T22:00:00.000Z')
  expect(times.wallMoved).toBeCloseTo(30_000, 3)
  expect(times.nowMoved).toBeCloseTo(30_000, 3)
  expect(errors).toEqual([])
})

test('normal visits still run on real time', async ({ page }) => {
  const errors = await boot(page, BUSY)
  expect(await page.evaluate(() => '__tqwClock' in window)).toBe(false)
  await page.waitForTimeout(1_000)
  const first = await page.screenshot()
  await page.waitForTimeout(1_000)
  const second = await page.screenshot()
  expect(second.equals(first)).toBe(false)
  expect(errors).toEqual([])
})

// Not a pass/fail check: a first look at how fast the world renders when
// nothing waits for real time. Run with:  npx playwright test world-clock -g speed
test('speed: rendering a stormy minute on the manual clock', async ({ page }, info) => {
  test.slow()
  await boot(page, `${BUSY}&time=manual`)
  await step(page, 30)
  const stepOnly = await page.evaluate(([frame]) => {
    const clock = (window as unknown as { __tqwClock: StepClock }).__tqwClock
    const started = performance.now()
    for (let i = 0; i < 1800; i += 1) clock.step(frame) // one minute of world
    return performance.now() - started
  }, [FRAME] as const)

  // Stepping plus pulling every frame out of the page, as the recorder must.
  const captured = 90
  const startedCapture = Date.now()
  for (let i = 0; i < captured; i += 1) {
    await step(page, 1)
    await page.screenshot({ type: 'jpeg', quality: 90 })
  }
  const captureMs = Date.now() - startedCapture
  const report = {
    drawOnlyTimesRealTime: +(60_000 / stepOnly).toFixed(2),
    withScreenshotTimesRealTime: +((captured * FRAME) / captureMs).toFixed(2),
  }
  info.annotations.push({ type: 'speed', description: JSON.stringify(report) })
  console.log('world-clock speed', report)
})

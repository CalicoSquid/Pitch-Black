import { expect, test, type Page } from 'playwright/test'
import { createWorldPlan } from '../../src/world/worldPlan'

const START = '2026-12-13T22:00:00.000Z'
const EPOCH = Date.parse(START)
const SEED = 412
const WORLD_KEY = 'this-quiet-world-world-v1'

type StepClock = { step: (ms: number) => void; wallNow: () => number }

async function boot(page: Page, url: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  return errors
}

/** Move the page's world to an exact moment, one second per frame. */
async function stepTo(page: Page, time: number) {
  await page.evaluate((target) => {
    const clock = (window as unknown as { __tqwClock: StepClock }).__tqwClock
    while (clock.wallNow() < target) clock.step(Math.min(1_000, target - clock.wallNow()))
  }, time)
}

test('the page shows exactly the weather its world plan says, moment by moment', async ({ page }) => {
  test.slow()
  const errors = await boot(page, `/?world=black&alive=1&seed=${SEED}&time=manual&timeStart=${START}`)
  const plan = createWorldPlan({ seed: SEED, epoch: EPOCH })
  const main = page.locator('main.pitchblack')
  await expect(main).toHaveAttribute('data-alive', 'on')

  let checked = 0
  for (let segment = plan.weatherAt(EPOCH); segment.startsAt < EPOCH + 3 * 60 * 60_000; segment = plan.weatherAt(segment.endsAt)) {
    await stepTo(page, segment.startsAt + 2_000)
    await expect(main).toHaveAttribute('data-alive-phase', segment.phase)
    checked += 1
  }
  expect(checked).toBeGreaterThan(8)
  expect(errors).toEqual([])
})

test('a planned airplane crosses the sky at its planned moment', async ({ page }) => {
  // The jump to the airplane runs an hour of world time in one go, with no
  // chance for React to draw in between. The opening lantern never renders, so
  // this also proves a crossing that never finished can't block the sky forever.
  test.slow()
  const errors = await boot(page, `/?world=black&alive=1&seed=${SEED}&time=manual&timeStart=${START}`)
  const plan = createWorldPlan({ seed: SEED, epoch: EPOCH })
  const airplane = plan.eventsBetween(EPOCH, EPOCH + 24 * 60 * 60_000).find((event) => event.type === 'life' && event.life.kind === 'airplane')
  expect(airplane, 'world 412 has an airplane in its first day').toBeTruthy()

  await stepTo(page, airplane!.at - 5_000)
  await expect(page.locator('.ambient-airplane')).toHaveCount(0)
  await stepTo(page, airplane!.at + 2_000)
  await expect(page.locator('.ambient-airplane')).toHaveCount(1)
  await stepTo(page, airplane!.endsAt + 5_000)
  await expect(page.locator('.ambient-airplane')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a visitor keeps the same world across visits, and old schedules are cleared', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded-old-keys')) return
    sessionStorage.setItem('seeded-old-keys', '1')
    localStorage.setItem('this-quiet-world-alive-timeline-v1', '{"version":1}')
    localStorage.setItem('this-quiet-world-alive-life-events-v4', '{"version":4}')
  })
  const errors = await boot(page, '/?world=black&alive=1')
  const first = await page.evaluate((key) => localStorage.getItem(key), WORLD_KEY)
  expect(first).toBeTruthy()
  const saved = JSON.parse(first!)
  expect(saved.version).toBe(1)
  expect(Number.isInteger(saved.seed)).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('this-quiet-world-alive-timeline-v1'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('this-quiet-world-alive-life-events-v4'))).toBeNull()

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  expect(await page.evaluate((key) => localStorage.getItem(key), WORLD_KEY)).toBe(first)

  // Opening someone else's world by number never replaces your own.
  await page.goto('/?world=black&alive=1&seed=7')
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  expect(await page.evaluate((key) => localStorage.getItem(key), WORLD_KEY)).toBe(first)
  expect(errors).toEqual([])
})

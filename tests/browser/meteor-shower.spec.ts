import { expect, test, type Page } from 'playwright/test'
import { createWorldPlan } from '../../src/world/worldPlan'

const SEED = 412
type StepClock = { step: (ms: number) => void; wallNow: () => number }

async function boot(page: Page, start: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(`/?world=black&alive=1&seed=${SEED}&time=manual&timeStart=${start}`)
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

const meteors = (page: Page) => page.locator('.alive-shower-meteor')

test('on the Geminid peak, each planned meteor crosses the sky at its moment', async ({ page }) => {
  test.slow()
  // Geminids 2026: maximum 14 Dec, about 13:45 UT.
  const start = '2026-12-14T13:00:00.000Z'
  const epoch = Date.parse(start)
  const errors = await boot(page, start)
  const plan = createWorldPlan({ seed: SEED, epoch })
  const planned = plan.eventsBetween(epoch + 30_000, epoch + 90 * 60_000).filter((e) => e.type === 'meteor')
  expect(planned.length).toBeGreaterThan(20)

  let shown = 0
  for (const event of planned.slice(0, 6)) {
    await stepTo(page, event.at + 200)
    await expect(meteors(page).first()).toBeAttached()
    shown += 1
  }
  expect(shown).toBe(6)

  // And they tidy themselves away.
  const last = planned[5]
  await stepTo(page, Math.min(planned[6].at - 100, last.endsAt + 5_000))
  if (planned[6].at - last.endsAt > 5_500) await expect(meteors(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('no shower in March', async ({ page }) => {
  const start = '2026-03-10T22:00:00.000Z'
  const epoch = Date.parse(start)
  const errors = await boot(page, start)
  expect(createWorldPlan({ seed: SEED, epoch }).eventsBetween(epoch, epoch + 6 * 3_600_000).some((e) => e.type === 'meteor')).toBe(false)
  await stepTo(page, epoch + 10 * 60_000)
  await expect(meteors(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('on a shower night a quiet note says so, then fades, and stays quiet in March', async ({ page }) => {
  const note = page.locator('.shower-note')
  // The Geminids are well under way on the 13th; on the 14th they peak.
  let errors = await boot(page, '2026-12-13T02:00:00.000Z')
  await expect(note).not.toHaveClass(/visible/)
  await stepTo(page, Date.parse('2026-12-13T02:00:04.000Z'))
  await expect(note).toHaveClass(/visible/)
  await expect(note).toHaveText('the geminids are falling tonight')
  await stepTo(page, Date.parse('2026-12-13T02:00:20.000Z'))
  await expect(note).not.toHaveClass(/visible/)
  // Once a visit: it doesn't come back.
  await stepTo(page, Date.parse('2026-12-13T02:30:00.000Z'))
  await expect(note).not.toHaveClass(/visible/)
  expect(errors).toEqual([])

  errors = await boot(page, '2026-12-14T13:00:00.000Z')
  await stepTo(page, Date.parse('2026-12-14T13:00:04.000Z'))
  await expect(note).toHaveText('the geminids peak tonight')
  expect(errors).toEqual([])

  errors = await boot(page, '2026-03-10T22:00:00.000Z')
  await stepTo(page, Date.parse('2026-03-10T22:00:30.000Z'))
  await expect(note).not.toHaveClass(/visible/)
  expect(errors).toEqual([])
})

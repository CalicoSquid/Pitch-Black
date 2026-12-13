import { expect, test, type Page } from 'playwright/test'
import { createWorldPlan, isNotable } from '../../src/world/worldPlan'

const T0 = '2026-12-13T22:00:00.000Z'
const EPOCH = Date.parse(T0)
const HOUR = 60 * 60_000
const SEED = 412

type StepClock = { step: (ms: number) => void; wallNow: () => number }

const NAMES: Record<string, [string, string]> = {
  owl: ['an owl', 'owls'],
  'owl-army': ['a parliament of owls', 'parliaments of owls'],
  'owl-ufo': ['an owl taken by a UFO', 'owls taken by UFOs'],
  aurora: ['the aurora', 'auroras'],
  supernova: ['a supernova', 'supernovas'],
  'great-meteor': ['a great meteor', 'great meteors'],
  'distant-storm': ['a storm far away', 'storms far away'],
  'impossible-star': ['the impossible star', 'impossible stars'],
  train: ['the night train', 'night trains'],
  lantern: ['someone passing with a lantern', 'lanterns passing'],
}

function notableKinds(seed: number, from: number, to: number) {
  const plan = createWorldPlan({ seed, epoch: EPOCH })
  return [...new Set(plan.eventsBetween(from, to).filter(isNotable).map((e) => (e.type === 'rare' ? e.rare : e.type === 'life' ? e.life.kind : '')))]
}

async function boot(page: Page, url: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  // Not a first visit: skip the welcome whisper.
  await page.addInitScript(() => localStorage.setItem('this-quiet-world-welcomed-v2', '1'))
  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  return errors
}

/** Let world time pass with nobody touching anything. */
async function sleepFor(page: Page, ms: number) {
  await page.evaluate((duration) => {
    const clock = (window as unknown as { __tqwClock: StepClock }).__tqwClock
    const target = clock.wallNow() + duration
    while (clock.wallNow() < target) clock.step(Math.min(5_000, target - clock.wallNow()))
  }, ms)
}

const card = (page: Page) => page.locator('dialog.morning-card-dialog')

// The night under test: from the tap an hour in, to the tap nine hours in.
const NIGHT: [number, number] = [EPOCH + HOUR, EPOCH + 9 * HOUR]
const findSeed = (test: (kinds: string[]) => boolean) => {
  for (let seed = 1; seed < 5_000; seed += 1) if (test(notableKinds(seed, ...NIGHT))) return seed
  throw new Error('no such world')
}
const BUSY_SEED = findSeed((kinds) => kinds.length >= 3)
const STILL_SEED = findSeed((kinds) => kinds.length === 0)

test('after a night of quiet, the first tap shows what played, in your world', async ({ page }) => {
  test.slow()
  const errors = await boot(page, `/?world=black&alive=1&seed=${BUSY_SEED}&time=manual&timeStart=${T0}`)
  await expect(card(page)).not.toBeVisible()

  // A short break is not a night.
  await sleepFor(page, HOUR)
  await page.mouse.click(640, 300)
  await expect(card(page)).not.toBeVisible()

  await sleepFor(page, 8 * HOUR)
  await page.mouse.click(640, 300)
  await expect(card(page)).toBeVisible()
  await expect(card(page)).toContainText('WHILE YOU SLEPT')
  const text = (await card(page).innerText()).toLowerCase()
  const expected = notableKinds(BUSY_SEED, ...NIGHT)
  for (const kind of expected) {
    const [one, many] = NAMES[kind]
    expect(text.includes(one) || text.includes(many), `card mentions ${kind}: ${text}`).toBe(true)
  }
  expect(text).not.toContain('kept going')

  await card(page).getByRole('button', { name: 'Close the morning card' }).click()
  await expect(card(page)).not.toBeVisible()
  expect(errors).toEqual([])
})

test('a night where nothing stirred says so', async ({ page }) => {
  test.slow()
  const errors = await boot(page, `/?world=black&alive=1&seed=${STILL_SEED}&time=manual&timeStart=${T0}`)
  await sleepFor(page, HOUR)
  await page.mouse.click(640, 300)
  await sleepFor(page, 8 * HOUR)
  await page.mouse.click(640, 300)
  await expect(card(page)).toContainText('A still night. Nothing stirred.')
  expect(errors).toEqual([])
})

test('back after a closed night: your world kept going', async ({ browser }) => {
  const context = await browser.newContext()
  // This visitor's own world is world 412, begun at T0.
  await context.addInitScript(([seed, epoch]) => {
    if (!localStorage.getItem('this-quiet-world-world-v1')) {
      localStorage.setItem('this-quiet-world-world-v1', JSON.stringify({ version: 1, seed, epoch }))
    }
  }, [SEED, EPOCH] as const)

  const evening = await context.newPage()
  await boot(evening, `/?world=black&alive=1&time=manual&timeStart=${T0}`)
  await expect(card(evening)).not.toBeVisible()
  await evening.close()

  const morning = await context.newPage()
  const errors = await boot(morning, `/?world=black&alive=1&time=manual&timeStart=${new Date(EPOCH + 8 * HOUR).toISOString()}`)
  await expect(card(morning)).toBeVisible()
  await expect(card(morning)).toContainText('Your world kept going while you were away')

  // It can be opened again from More.
  await card(morning).getByRole('button', { name: 'Close the morning card' }).click()
  await morning.getByRole('button', { name: 'More settings', exact: true }).click()
  await morning.getByRole('button', { name: /While you slept/ }).click()
  await expect(card(morning)).toBeVisible()
  await expect(card(morning)).toContainText('Your world kept going while you were away')
  expect(errors).toEqual([])
  await context.close()
})

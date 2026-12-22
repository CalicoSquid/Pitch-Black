import { expect, test, type Page } from 'playwright/test'
import { createWorldPlan, isNotable } from '../../src/world/worldPlan'

// An ordinary night: no meteor shower (those have their own tests).
const T0 = '2026-11-13T22:00:00.000Z'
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
  return null
}
const BUSY_SEED = findSeed((kinds) => kinds.length >= 3)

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
    expect(text.includes(one.toLowerCase()) || text.includes(many.toLowerCase()), `card mentions ${kind}: ${text}`).toBe(true)
  }
  expect(text).not.toContain('kept going')

  await card(page).getByRole('button', { name: 'Close the morning card' }).click()
  await expect(card(page)).not.toBeVisible()
  expect(errors).toEqual([])
})

test('a night where nothing stirred says so', async ({ page }) => {
  // Since the livelier pacing every cycle holds a notable moment, so no world
  // has a still night any more. Kept for if the pacing ever allows one again.
  const STILL_SEED = findSeed((kinds) => kinds.length === 0)
  test.skip(STILL_SEED === null, 'no world has a still night under the current pacing')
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

const SKY_KINDS = ['owl', 'owl-army', 'owl-ufo', 'aurora', 'supernova', 'great-meteor', 'impossible-star']

async function wakeToCard(page: Page) {
  await sleepFor(page, HOUR)
  await page.mouse.click(640, 300)
  await sleepFor(page, 8 * HOUR)
  await page.mouse.click(640, 300)
  await expect(card(page)).toBeVisible()
}

test('tap a moment on the card and it plays again', async ({ page }) => {
  test.slow()
  const seed = findSeed((kinds) => kinds.some((kind) => SKY_KINDS.includes(kind)))
  const kind = notableKinds(seed, ...NIGHT).find((k) => SKY_KINDS.includes(k))!
  const errors = await boot(page, `/?world=black&alive=1&seed=${seed}&time=manual&timeStart=${T0}`)
  await wakeToCard(page)
  await expect(card(page)).toContainText('Tap a moment to see it again.')
  const sky = page.locator('.rare-sky-event-canvas')
  await expect(sky).toHaveCount(0)

  const [one, many] = NAMES[kind]
  await card(page).getByRole('button', { name: new RegExp(`^See again: (${one}|\\d+ ${many})( at |$)`) }).click()
  await expect(card(page)).not.toBeVisible()
  await expect(sky).toHaveCount(1)

  // It plays out and leaves, like the first time.
  await sleepFor(page, 100_000)
  await expect(sky).toHaveCount(0)
  expect(errors).toEqual([])
})

test('share the night: a picture, and a link that opens the same world', async ({ browser }) => {
  test.slow()
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  // No share sheet here, as on most desktops: the picture is saved instead.
  await context.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  const page = await context.newPage()
  const errors = await boot(page, `/?world=black&alive=1&seed=${BUSY_SEED}&time=manual&timeStart=${T0}`)
  await wakeToCard(page)

  const downloading = page.waitForEvent('download')
  await card(page).getByRole('button', { name: 'Share this night' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('while-you-slept.png')
  await expect(card(page).getByRole('status')).toHaveText('Picture saved. The link to your world is copied.')
  const picture = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob())
    return [bitmap.width, bitmap.height]
  }, await download.url())
  expect(picture).toEqual([1080, 1350])

  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toMatch(new RegExp(`/\\?night=${BUSY_SEED}-[0-9a-z]+$`))
  expect(new URL(link).searchParams.get('night')).toBe(`${BUSY_SEED}-${EPOCH.toString(36)}`)

  // Someone opens it later: they're in that world, at its current moment, and
  // it doesn't replace their own.
  const friend = await browser.newPage()
  // A moment of weather a day later, so the check can't pass on the calm default.
  const plan = createWorldPlan({ seed: BUSY_SEED, epoch: EPOCH })
  let later = EPOCH + 30 * HOUR
  while (plan.weatherAt(later).phase === 'calm') later = plan.weatherAt(later).endsAt + 60_000
  await boot(friend, `${new URL(link).search}&world=black&alive=1&time=manual&timeStart=${new Date(later).toISOString()}`.replace(/^\?/, '/?'))
  const expected = plan.weatherAt(later).phase
  await expect(friend.locator('main.pitchblack')).toHaveAttribute('data-alive-phase', expected)
  expect(await friend.evaluate(() => localStorage.getItem('this-quiet-world-world-v1'))).toBeNull()
  await friend.close()
  expect(errors).toEqual([])
  await context.close()
})

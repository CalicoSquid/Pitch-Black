import { expect, test, type Page } from 'playwright/test'

const WELCOMED = 'this-quiet-world-welcomed-v2'
const PREFERENCES = 'pitchblack-preferences-v2'

async function open(page: Page, setup: Record<string, string> = {}) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((items) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value)
  }, setup)
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  return errors
}

const main = (page: Page) => page.locator('main.pitchblack')
const soundButton = (page: Page) => page.locator('.dock-essentials').getByRole('button', { name: /nighttime sound/ })

test('a first visit opens on the world, already running, with sound one tap away', async ({ page }) => {
  const errors = await open(page)
  await expect(main(page)).toHaveAttribute('data-alive', 'on')
  const whisper = page.locator('.first-visit-whisper')
  await expect(whisper).toContainText('already running')
  await expect(whisper).toContainText('Tap anywhere for sound.')
  await expect(page.getByRole('button', { name: 'Let the world live on its own' })).toHaveCount(0)
  await expect(soundButton(page)).toHaveAccessibleName('Mute nighttime sound')

  await page.mouse.click(400, 300)
  await expect(whisper).not.toHaveClass(/visible/)
  await expect(page.locator('.sound-hint')).not.toHaveClass(/visible/)
  expect(errors).toEqual([])
})

test('coming back: a quiet "tap for sound" that fades on the first touch', async ({ page }) => {
  const errors = await open(page, { [WELCOMED]: '1' })
  const hint = page.locator('.sound-hint')
  await expect(hint).toHaveClass(/visible/)
  await expect(hint).toHaveText('tap for sound')
  await page.keyboard.press('Shift')
  await expect(hint).not.toHaveClass(/visible/)
  expect(errors).toEqual([])
})

test('someone who muted it stays muted, with no hint', async ({ page }) => {
  await open(page, { [WELCOMED]: '1', [PREFERENCES]: JSON.stringify({ scene: 'black', showClock: false, soundOn: false, volume: 0.6, aliveOn: true, layers: { moon: false, storm: false, fireflies: false } }) })
  await expect(main(page)).toHaveAttribute('data-alive', 'on')
  await expect(page.locator('.sound-hint')).not.toHaveClass(/visible/)
  await expect(soundButton(page)).toHaveAccessibleName('Enable nighttime sound')
})

test('the old untouched opening becomes the living world; a real choice is kept', async ({ browser }) => {
  const untouched = await browser.newPage()
  await open(untouched, { [WELCOMED]: '1', [PREFERENCES]: JSON.stringify({ scene: 'black', showClock: false, soundOn: false, volume: 1, aliveOn: false, layers: { moon: false, storm: false, fireflies: false } }) })
  await expect(main(untouched)).toHaveAttribute('data-alive', 'on')
  await untouched.close()

  const chose = await browser.newPage()
  await open(chose, { [WELCOMED]: '1', [PREFERENCES]: JSON.stringify({ scene: 'rain', showClock: false, soundOn: false, volume: 1, aliveOn: false, layers: { moon: false, storm: false, fireflies: false } }) })
  await expect(main(chose)).toHaveAttribute('data-alive', 'off')
  await expect(main(chose)).toHaveAttribute('data-scene', 'rain')
  await chose.close()
})

test('the sky chip says what the sky is doing, and picks another', async ({ page }) => {
  const errors = await open(page, { [WELCOMED]: '1' })
  await page.mouse.move(300, 300)
  const chip = page.getByRole('button', { name: /^Sky: / })
  await expect(chip).toHaveAccessibleName(/^Sky: This world, (clear|rain coming|rain|storm|clearing|snow coming|snow)\. Choose the sky$/)
  await chip.click()
  await expect(page.getByRole('button', { name: 'This world: let it live on its own' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Toggle moon' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Rain scene', exact: true }).click()
  await expect(main(page)).toHaveAttribute('data-alive', 'off')
  await expect(main(page)).toHaveAttribute('data-scene', 'rain')
  await expect(page.getByRole('button', { name: 'Toggle moon' })).toBeVisible()
  await expect(page.locator('.sky-note')).toContainText('This world keeps going underneath')

  await expect(chip).toHaveAccessibleName('Sky: Rain. Choose the sky')

  // Back to this world from the same chip.
  await page.getByRole('button', { name: 'This world: let it live on its own' }).click()
  await expect(main(page)).toHaveAttribute('data-alive', 'on')
  await expect(page.locator('#sky-picker')).not.toHaveClass(/visible/)
  await expect(chip).toHaveAccessibleName(/^Sky: This world, /)
  expect(errors).toEqual([])
})

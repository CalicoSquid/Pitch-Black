import { expect, test, type Page } from 'playwright/test'

async function open(page: Page, items: Record<string, string> = { 'this-quiet-world-welcomed-v2': '1' }, url = '/') {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((entries) => { for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v) }, items)
  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  return errors
}

const goodNight = (page: Page) => page.getByRole('button', { name: /^Good night/ })
const bar = (page: Page) => page.locator('.main-control-dock')
const card = (page: Page) => page.locator('.good-night-card')

for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 720 }]) {
  test(`good night dims the world, sets a timer and a tap brings it back at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const errors = await open(page)
    await expect(goodNight(page)).toBeInViewport({ ratio: 1 })
    await goodNight(page).click()
    await expect(page.locator('.good-night-dim')).toHaveCount(1)
    await expect(bar(page)).not.toHaveClass(/visible/)
    for (const name of ['30 min', '1 hour', '2 hours', 'All night']) {
      const choice = card(page).getByRole('button', { name, exact: true })
      await expect(choice).toBeInViewport({ ratio: 1 })
      expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await card(page).getByRole('button', { name: '1 hour', exact: true }).click()
    await expect(card(page)).toContainText('The sound fades in')
    await expect(page.locator('.good-night-dim')).toHaveCount(1)
    await expect(card(page)).not.toHaveClass(/visible/, { timeout: 6_000 })

    await page.mouse.click(viewport.width / 2, 120)
    await expect(page.locator('.good-night-dim')).toHaveCount(0)
    await expect(bar(page)).toHaveClass(/visible/)
    expect(errors).toEqual([])
  })
}

test('good night leaves a muted world muted', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Mute nighttime sound', exact: true }).click()
  await goodNight(page).click()
  await expect(card(page)).toContainText('The sound is off')
  await expect(card(page).getByRole('button')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.good-night-dim')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Enable nighttime sound', exact: true })).toHaveCount(1)
})

test('a first visit is greeted by the owl within seconds, once', async ({ page }) => {
  const errors = await open(page, {})
  await expect(page.locator('.rare-sky-event-canvas')).toHaveCount(1, { timeout: 12_000 })
  expect(Number(await page.evaluate(() => localStorage.getItem('this-quiet-world-greeted-at')))).toBeGreaterThan(0)
  await expect(page.locator('.rare-sky-event-canvas')).toHaveCount(0, { timeout: 14_000 })
  expect(errors).toEqual([])
})

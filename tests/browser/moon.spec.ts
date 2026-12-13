import { expect, test, type Page } from 'playwright/test'

async function open(page: Page, timeStart: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('this-quiet-world-welcomed-v2', '1'))
  await page.goto(`/?time=manual&timeStart=${timeStart}`)
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  return errors
}

const moon = (page: Page) => page.locator('.global-moon')

test('the moon is the real one for the date, and keeps up while the page stays open', async ({ page }) => {
  // Full moon: 23 Apr 2024, 23:49 UTC.
  const errors = await open(page, '2024-04-23T23:49:00.000Z')
  await expect(moon(page)).toHaveAttribute('aria-label', 'Moon, full moon, 100 percent illuminated')

  // Left open for four days, it wanes.
  await page.evaluate(() => {
    const clock = (window as unknown as { __tqwClock: { step: (ms: number) => void } }).__tqwClock
    for (let i = 0; i < 4 * 24 * 6; i += 1) clock.step(10 * 60_000)
  })
  await expect(moon(page)).toHaveAttribute('aria-label', /^Moon, waning gibbous, (8\d|9\d) percent illuminated$/)

  await page.mouse.move(300, 300)
  await page.getByRole('button', { name: /^Sky: / }).click()
  await expect(page.locator('.sky-moon')).toHaveText(/^Tonight’s moon: waning gibbous, \d+% lit$/)
  expect(errors).toEqual([])
})

test('south of the equator the moon is the other way up', async ({ browser }) => {
  for (const [timezoneId, southern] of [['Europe/London', false], ['Australia/Sydney', true]] as const) {
    const context = await browser.newContext({ timezoneId })
    const page = await context.newPage()
    // A waxing crescent, 11 Apr 2024.
    await open(page, '2024-04-11T20:00:00.000Z')
    await expect(moon(page)).toHaveAttribute('aria-label', /^Moon, waxing crescent, /)
    const svg = moon(page).locator('svg')
    if (southern) await expect(svg).toHaveClass(/southern/)
    else await expect(svg).not.toHaveClass(/southern/)
    await context.close()
  }
})

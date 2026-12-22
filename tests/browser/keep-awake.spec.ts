import { expect, test, type Page } from 'playwright/test'

// A stand-in wake lock that counts what is held.
async function open(page: Page, url = '/') {
  await page.addInitScript(() => {
    const locks = { held: 0 }
    ;(window as unknown as { __locks: typeof locks }).__locks = locks
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          locks.held += 1
          const sentinel = new EventTarget() as EventTarget & { release: () => Promise<void> }
          sentinel.release = async () => { locks.held -= 1; sentinel.dispatchEvent(new Event('release')) }
          return sentinel
        },
      },
    })
    localStorage.setItem('this-quiet-world-welcomed-v2', '1')
  })
  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
}

const held = (page: Page) => page.evaluate(() => (window as unknown as { __locks: { held: number } }).__locks.held)

test('the screen stays on while there is sound, and is let go when it is muted', async ({ page }) => {
  await open(page)
  await page.mouse.click(400, 300)
  await expect.poll(() => held(page)).toBe(1)
  await page.getByRole('button', { name: 'Mute nighttime sound', exact: true }).click()
  await expect.poll(() => held(page)).toBe(0)
  await page.getByRole('button', { name: 'Enable nighttime sound', exact: true }).click()
  await expect.poll(() => held(page)).toBe(1)
})

test('turning Keep screen on off is remembered', async ({ page }) => {
  await open(page)
  await page.mouse.click(400, 300)
  await expect.poll(() => held(page)).toBe(1)
  await page.getByRole('button', { name: 'More settings', exact: true }).click()
  const row = page.getByRole('button', { name: /^Keep screen on/ })
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await row.click()
  await expect(row).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => held(page)).toBe(0)

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  await page.mouse.click(400, 300)
  await expect(page.locator('.sound-hint')).not.toHaveClass(/visible/)
  expect(await held(page)).toBe(0)
})

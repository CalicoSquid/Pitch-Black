import { expect, test } from 'playwright/test'

test('?record=1 shows only the world: no controls, words, welcome or cursor', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  // A first visit, on a shower night, with sound on by default: all the things that would show text.
  await page.goto('/?world=black&alive=1&night=1&time=manual&timeStart=2026-12-14T13:00:00.000Z&record=1')
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  await page.evaluate(() => {
    const clock = (window as unknown as { __tqwClock: { step: (ms: number) => void } }).__tqwClock
    for (let i = 0; i < 20; i += 1) clock.step(1_000)
  })
  await page.mouse.move(640, 360)

  await expect(page.locator('html')).toHaveAttribute('data-recording', '1')
  for (const selector of ['.first-visit-whisper', '.shower-note', '.sound-hint', '.brand-whisper', '.control-dock', '.utility-panel', 'dialog']) {
    for (const element of await page.locator(selector).all()) await expect(element).toBeHidden()
  }
  const visibleText = await page.evaluate(() => document.body.innerText.trim())
  expect(visibleText).toBe('')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('main')!).cursor)).toBe('none')
  expect(errors).toEqual([])
})

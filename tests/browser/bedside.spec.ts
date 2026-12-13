import { expect, test } from 'playwright/test'

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }]) {
  test('bedside controls stay accessible at ' + viewport.width + 'x' + viewport.height, async ({ page }) => {
    await page.setViewportSize(viewport)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
    const essentials = page.locator('.dock-essentials')
    for (const name of ['Mute nighttime sound', 'More settings']) {
      const button = essentials.getByRole('button', { name, exact: true })
      await expect(button).toBeInViewport({ ratio: 1 })
      const box = await button.boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
    await page.getByRole('button', { name: 'More settings', exact: true }).click()
    await expect(page.locator('.first-visit-whisper')).toBeHidden()
    await page.getByRole('button', { name: /Sleep timer Fade/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Start timer', exact: true }).click()
    await page.getByRole('button', { name: 'More settings', exact: true }).click()
    await page.getByRole('button', { name: /Sleep timer Fade/ }).click()
    await expect(page.getByRole('button', { name: 'Cancel timer', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // Clock and fullscreen live under More.
    await page.getByRole('button', { name: 'More settings', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Toggle clock', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Enter fullscreen', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    // The sky chip sits in full view, and its choices fit on the smallest screen.
    const chip = page.getByRole('button', { name: /^Sky: / })
    await expect(chip).toBeInViewport({ ratio: 1 })
    await chip.click()
    for (const name of ['This world: let it live on its own', 'Rain scene', 'Snow scene', 'Ember scene', 'Black: clear the visible world to pure black']) {
      const choice = page.getByRole('button', { name, exact: true })
      await choice.focus()
      await expect(choice).toBeInViewport({ ratio: 1 })
      expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await expect(essentials.getByRole('button', { name: 'More settings', exact: true })).toBeInViewport({ ratio: 1 })
    expect(errors).toEqual([])
  })
}

test('sunrise preview finishes, can be stopped, and refresh cancels an armed alarm', async ({ page }) => {
  // The living world runs from the first frame now: a long test under load needs the room.
  test.slow()
  // Evening, so the default 7:00 alarm is hours away: run at dawn, this test
  // used to find the sunrise already rising.
  const clockTime = new Date()
  clockTime.setHours(22, 0, 0, 0)
  await page.clock.install({ time: clockTime })
  await page.clock.pauseAt(new Date(clockTime.getTime() + 1_000))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })
  await page.getByRole('button', { name: 'More settings', exact: true }).click()
  await page.getByRole('button', { name: /Sunrise alarm Wake/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Refreshing or closing this page cancels the alarm.')
  const volume = page.getByRole('slider', { name: 'Wake-up sound level' })
  await volume.fill('0')
  await page.getByRole('button', { name: 'Preview sunrise', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Sunrise preview' })).toBeVisible()
  await page.clock.fastForward(24_100)
  await expect(page.getByRole('region', { name: 'Sunrise preview' })).toContainText('Returning to night')
  await page.clock.fastForward(2_100)
  await expect(page.getByRole('region', { name: 'Sunrise preview' })).toHaveCount(0)
  await page.mouse.move(30, 30)
  await page.getByRole('button', { name: 'More settings', exact: true }).click()
  await page.getByRole('button', { name: /Sunrise alarm Wake/ }).click()
  await page.getByRole('button', { name: 'Preview sunrise', exact: true }).click()
  await page.getByRole('button', { name: 'End preview', exact: true }).click()
  await page.clock.fastForward(2_100)
  await expect(page.getByRole('region', { name: 'Sunrise preview' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More settings', exact: true }).click()
  await page.getByRole('button', { name: /Sunrise alarm Wake/ }).click()
  await page.getByRole('button', { name: 'Arm sunrise', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Sunrise armed')
  await page.reload()
  await page.getByRole('button', { name: 'More settings', exact: true }).click()
  await expect(page.getByRole('button', { name: /Sunrise alarm Wake/ })).toContainText('Off')
})

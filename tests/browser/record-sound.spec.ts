import { expect, test } from 'playwright/test'

type RecordingAudio = {
  begin: (seconds: number) => Promise<void>
  advance: () => Promise<void>
  end: () => Promise<void>
  take: () => { startedAt: number; base64: string; last: boolean } | null
  sampleRate: number
  tailSeconds: number
}

test('recording renders the page’s own sound offline, in step with the world', async ({ page }) => {
  test.slow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 640, height: 360 })
  // Rain in house world 1.
  await page.goto('/?world=black&alive=1&night=1&time=manual&timeStart=2026-12-14T22:20:00.000Z&record=1&sound=1')
  await expect(page.locator('html')).toHaveAttribute('data-tqw-booted', '1', { timeout: 30_000 })

  const result = await page.evaluate(async () => {
    const w = window as unknown as { __tqwAudio: RecordingAudio; __tqwClock: { step: (ms: number) => void; wallNow: () => number } }
    const audio = w.__tqwAudio
    const clock = w.__tqwClock
    const startedAt = clock.wallNow()
    await audio.begin(10)
    for (let i = 0; i < 300; i += 1) {
      clock.step(1000 / 30)
      await new Promise((resolve) => setTimeout(resolve, 0))
      await audio.advance()
    }
    await audio.end()
    let bytes = ''
    let startedAtReported = 0
    for (let part = audio.take(); part; part = part.last ? null : audio.take()) {
      bytes += atob(part.base64)
      startedAtReported = part.startedAt
    }
    const samples = new Int16Array(bytes.length / 2)
    for (let i = 0; i < samples.length; i += 1) samples[i] = (bytes.charCodeAt(2 * i) | (bytes.charCodeAt(2 * i + 1) << 8)) << 16 >> 16
    const rms = (from: number, to: number) => {
      let sum = 0
      for (let i = from * audio.sampleRate * 2; i < to * audio.sampleRate * 2; i += 1) sum += samples[i] * samples[i]
      return Math.sqrt(sum / ((to - from) * audio.sampleRate * 2))
    }
    return { seconds: samples.length / 2 / audio.sampleRate, tail: audio.tailSeconds, startedOk: startedAtReported === startedAt, rain: rms(3, 10), tailLevel: rms(10.5, 13.5), leftover: audio.take() }
  })

  expect(result.seconds).toBeCloseTo(10 + result.tail, 2)
  expect(result.startedOk).toBe(true)
  expect(result.rain).toBeGreaterThan(50) // rain, not silence
  expect(result.tailLevel).toBeGreaterThan(result.rain * 0.5) // the tail keeps the beds going for the crossfade
  expect(result.leftover).toBeNull()
  expect(errors).toEqual([])
})

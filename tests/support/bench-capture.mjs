// Scratch benchmark (not a test): screencast capture throughput, N browsers at once.
import { chromium } from 'playwright'
const URL = 'http://127.0.0.1:4176/?world=rain&storm=1&fireflies=1&moon=1&time=manual'
const FRAME = 1000 / 30
export async function run({ workers, frames, args = [] }) {
  const one = async () => {
    const browser = await chromium.launch({ args })
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
    await page.goto(URL)
    await page.waitForSelector('html[data-tqw-booted="1"]')
    await page.evaluate(() => { for (let i = 0; i < 60; i++) window.__tqwClock.step(1000 / 30) })
    const gpu = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const d = gl && gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'none' })
    const cdp = await page.context().newCDPSession(page)
    let waiting = null
    cdp.on('Page.screencastFrame', (f) => { cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); if (waiting) { const w = waiting; waiting = null; w() } })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 })
    return { browser, page, gpu, shoot: async () => { const p = new Promise((r) => { waiting = r; setTimeout(() => { if (waiting === r) { waiting = null; r() } }, 500) }); await page.evaluate((f) => window.__tqwClock.step(f), FRAME); await p } }
  }
  const pages = await Promise.all(Array.from({ length: workers }, one))
  const t = Date.now()
  await Promise.all(pages.map(async (p) => { for (let i = 0; i < frames; i++) await p.shoot() }))
  const ms = Date.now() - t
  await Promise.all(pages.map((p) => p.browser.close()))
  return { workers, gpu: pages[0].gpu.slice(0, 50), timesRealTime: +((workers * frames * FRAME) / ms).toFixed(2) }
}

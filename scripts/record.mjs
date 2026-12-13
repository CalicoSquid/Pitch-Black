#!/usr/bin/env node
// Render a night of This Quiet World to video, faster than real time.
//
//   node scripts/record.mjs --night 412 --from 2026-12-14T22:00Z --hours 12
//
// The page runs on its manual clock (?time=manual&record=1): for every frame
// the recorder steps the world 1/30 s, lets it draw, and takes the frame the
// browser's compositor produces (the screencast, about 2x quicker than
// screenshots). The world can't tell how long a frame took, so the video plays
// at normal speed however fast it rendered.
//
// A night is a pure function of its seed and the time, so it is cut into
// slices rendered side by side by several browsers, then joined. Cuts fall
// where a cycle of the night begins: the sky is calm and still there, so a
// join can't be seen. Each slice starts with a short warm-up that isn't kept.
//
// Writes <name>.mp4 (picture only for now; sound comes separately),
// <name>.chapters.txt, <name>.description.txt and <name>.json.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { rolldown } from 'rolldown'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FPS = 30
const FRAME = 1000 / FPS
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const { values: args } = parseArgs({
  options: {
    night: { type: 'string', default: '1' },
    from: { type: 'string' },
    hours: { type: 'string' },
    minutes: { type: 'string' },
    size: { type: 'string', default: '1920x1080' },
    workers: { type: 'string', default: '4' },
    split: { type: 'string', default: 'cycles' }, // 'cycles' (invisible joins) or 'anywhere' (benchmarks)
    warmup: { type: 'string', default: '30' }, // seconds
    encoder: { type: 'string', default: 'x264' }, // x264 or qsv
    out: { type: 'string', default: path.join(ROOT, 'renders') },
    name: { type: 'string' },
    url: { type: 'string' }, // a running site; otherwise build and serve dist/
    gpu: { type: 'boolean', default: true },
    help: { type: 'boolean', default: false },
  },
})

if (args.help || !args.from || (!args.hours && !args.minutes)) {
  console.log(`Usage: node scripts/record.mjs --from <ISO time> (--hours N | --minutes N) [options]

  --night 412           house world 412, or a person's world as <seed>-<epoch36>
  --from 2026-12-14T22:00Z   the moment the video starts (real date: moon, showers)
  --size 1920x1080      1080x1920 for Shorts
  --workers 4           browsers rendering side by side
  --split cycles        cut only where a cycle begins; 'anywhere' for benchmarks
  --warmup 30           seconds run before each slice and thrown away
  --encoder x264        or qsv (Intel Quick Sync)
  --out renders/        where the video, chapters and description go
  --url http://...      record a site that's already running`)
  process.exit(args.help ? 0 : 1)
}

const [width, height] = args.size.split('x').map(Number)
const from = Date.parse(args.from)
const duration = (Number(args.hours ?? 0) * HOUR) + (Number(args.minutes ?? 0) * MINUTE)
const totalFrames = Math.round(duration / FRAME)
if (!Number.isFinite(from) || !(totalFrames > 0) || !(width > 0) || !(height > 0)) throw new Error('Check --from, --hours/--minutes and --size')

// --- The world, from the same source the page runs ---------------------------

async function loadWorld() {
  const bundle = await rolldown({ input: path.join(ROOT, 'scripts/record-world.ts'), platform: 'node', logLevel: 'silent' })
  const { output } = await bundle.generate({ format: 'esm' })
  return import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString('base64')}`)
}

const world = await loadWorld()
const seed = world.parseNight(args.night)
if (!seed) throw new Error(`--night ${args.night}: not a night (412, or <seed>-<epoch36>)`)
const plan = world.createWorldPlan(seed)
const night = world.nightValue(seed)
const to = from + totalFrames * FRAME

// --- Where to cut ---------------------------------------------------------------

function cycleBounds(time) {
  let first = plan.tideAt(time)
  while (first.tide !== 'lively' && first.startsAt > seed.epoch) first = plan.tideAt(first.startsAt - 1)
  let last = plan.tideAt(time)
  while (last.tide !== 'still') last = plan.tideAt(last.endsAt)
  return [first.startsAt, last.endsAt]
}

function slices() {
  const workers = Math.max(1, Math.floor(Number(args.workers)))
  const cuts = new Set()
  for (let k = 1; k < workers; k += 1) {
    const target = from + (k * duration) / workers
    let at = target
    if (args.split === 'cycles') {
      const [start, end] = cycleBounds(target)
      at = target - start <= end - target ? start : end
    }
    const frame = Math.round((at - from) / FRAME)
    if (frame > FPS * 60 && frame < totalFrames - FPS * 60) cuts.add(frame)
  }
  const edges = [0, ...[...cuts].sort((a, b) => a - b), totalFrames]
  return edges.slice(0, -1).map((start, i) => ({ index: i, start, end: edges[i + 1] }))
}

// --- Serving the site -----------------------------------------------------------

function run(command, commandArgs, options = {}) {
  const child = spawn(command, commandArgs, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', ...options })
  return child
}

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  server.close()
  return port
}

async function startSite() {
  if (args.url) return { url: args.url.replace(/\/$/, ''), stop: () => {} }
  const build = run('npm', ['run', 'build'], { stdio: 'ignore' })
  const [code] = await once(build, 'exit')
  if (code !== 0) throw new Error('npm run build failed')
  const port = await freePort()
  const server = run('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch(url)).ok) break
    } catch { /* not yet */ }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  const stop = () => {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
    else server.kill()
  }
  return { url, stop }
}

// --- One slice: a browser stepping the world, frames into ffmpeg ---------------

const ENCODERS = {
  x264: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'],
  qsv: ['-c:v', 'h264_qsv', '-preset', 'slow', '-global_quality', '20', '-pix_fmt', 'nv12'],
}

async function renderSlice(site, slice, dir, progress) {
  const browser = await chromium.launch({ args: args.gpu ? ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] : [] })
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const warmupFrames = Math.round((Number(args.warmup) * 1000) / FRAME)
    const startsAt = from + (slice.start - warmupFrames) * FRAME
    const query = new URLSearchParams({ world: 'black', alive: '1', night, time: 'manual', timeStart: new Date(startsAt).toISOString(), record: '1' })
    await page.goto(`${site.url}/?${query}`)
    await page.waitForSelector('html[data-tqw-booted="1"]', { timeout: 60_000 })

    // Warm up, unrecorded, so the slice opens on a settled world.
    for (let done = 0; done < warmupFrames; done += 30) {
      await page.evaluate(([count, frame]) => { for (let i = 0; i < count; i += 1) window.__tqwClock.step(frame) }, [Math.min(30, warmupFrames - done), FRAME])
    }

    // A one-pixel corner that flickers between two blacks, so the compositor
    // sends a frame even when nothing in the world moved.
    await page.evaluate(() => {
      const tick = document.createElement('div')
      tick.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;z-index:2147483647;background:#000;pointer-events:none'
      document.body.appendChild(tick)
      let flip = false
      window.__tqwFrame = async (frame) => {
        window.__tqwClock.step(frame)
        flip = !flip
        tick.style.background = flip ? '#010101' : '#000'
        await new Promise((resolve) => setTimeout(resolve, 0)) // let React commit
      }
    })

    const file = path.join(dir, `slice-${String(slice.index).padStart(3, '0')}.mp4`)
    const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', ...ENCODERS[args.encoder], '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] })
    const ffmpegDone = once(ffmpeg, 'exit')

    const cdp = await page.context().newCDPSession(page)
    let waiting = null
    let last = null
    cdp.on('Page.screencastFrame', (event) => {
      cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {})
      if (waiting) {
        const resolve = waiting
        waiting = null
        resolve(Buffer.from(event.data, 'base64'))
      }
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height, everyNthFrame: 1 })

    let reused = 0
    for (let frame = slice.start; frame < slice.end; frame += 1) {
      const next = new Promise((resolve) => {
        waiting = resolve
        setTimeout(() => { if (waiting === resolve) { waiting = null; resolve(null) } }, 2_000)
      })
      await page.evaluate((ms) => window.__tqwFrame(ms), FRAME)
      const jpeg = (await next) ?? last
      if (!jpeg) continue
      if (jpeg === last) reused += 1
      last = jpeg
      if (!ffmpeg.stdin.write(jpeg)) await once(ffmpeg.stdin, 'drain')
      progress.done += 1
    }
    await cdp.send('Page.stopScreencast').catch(() => {})
    ffmpeg.stdin.end()
    const [code] = await ffmpegDone
    if (code !== 0) throw new Error(`ffmpeg failed on slice ${slice.index}`)
    if (errors.length > 0) console.warn(`slice ${slice.index}: page errors:`, errors.slice(0, 3))
    return { file, reused }
  } finally {
    await browser.close()
  }
}

// --- The night -------------------------------------------------------------------

const name = args.name ?? `night-${night}-${new Date(from).toISOString().slice(0, 16).replace(/[:T]/g, '')}-${Math.round(duration / MINUTE)}m${height > width ? '-vertical' : ''}`
const outDir = path.resolve(args.out)
const sliceDir = path.join(outDir, `.slices-${name}`)
await mkdir(sliceDir, { recursive: true })

const chapters = world.chaptersFor(plan, from, to)
const chapterList = world.chapterText(chapters, from)
const shower = world.showerAt(from + duration / 2)
const description = [
  `thisquiet.world/?night=${night}: open this same night in your browser.`,
  '',
  shower ? `Recorded on the night of ${shower.shower.name}.` : null,
  chapterList ? `${chapterList}\n` : null,
].filter((line) => line !== null).join('\n')

const plannedSlices = slices()
console.log(`Night ${night}, ${new Date(from).toISOString()} for ${world.timestamp(duration)}: ${totalFrames} frames at ${width}x${height}, ${plannedSlices.length} slice(s)`)
console.log(`${chapters.length} chapters${chapters.some((c) => c.veryRare) ? ' (with a very rare sighting!)' : ''}`)

const site = await startSite()
const progress = { done: 0 }
const started = Date.now()
const report = setInterval(() => {
  const seconds = (Date.now() - started) / 1000
  const speed = (progress.done * FRAME) / 1000 / seconds
  const left = ((totalFrames - progress.done) * FRAME) / 1000 / Math.max(speed, 0.001)
  console.log(`${((progress.done / totalFrames) * 100).toFixed(1)}%  ${speed.toFixed(2)}x real time  about ${world.timestamp(left * 1000)} left`)
}, 15_000)

let results
try {
  results = await Promise.all(plannedSlices.map((slice) => renderSlice(site, slice, sliceDir, progress)))
} finally {
  clearInterval(report)
  site.stop()
}

const listFile = path.join(sliceDir, 'slices.txt')
await writeFile(listFile, results.map((r) => `file '${r.file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
const video = path.join(outDir, `${name}.mp4`)
const join = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', video], { stdio: 'inherit' })
const [joined] = await once(join, 'exit')
if (joined !== 0) throw new Error('joining the slices failed')
await rm(sliceDir, { recursive: true, force: true })

const seconds = (Date.now() - started) / 1000
await writeFile(path.join(outDir, `${name}.chapters.txt`), `${chapterList}\n`)
await writeFile(path.join(outDir, `${name}.description.txt`), `${description}\n`)
await writeFile(path.join(outDir, `${name}.json`), JSON.stringify({
  night, seed: seed.seed, epoch: seed.epoch, from: new Date(from).toISOString(), to: new Date(to).toISOString(),
  frames: totalFrames, fps: FPS, size: `${width}x${height}`, slices: plannedSlices, renderSeconds: Math.round(seconds),
  timesRealTime: +((duration / 1000) / seconds).toFixed(2), reusedFrames: results.reduce((sum, r) => sum + r.reused, 0), chapters,
}, null, 2))
console.log(`Done in ${world.timestamp(seconds * 1000)} (${((duration / 1000) / seconds).toFixed(2)}x real time): ${video}`)

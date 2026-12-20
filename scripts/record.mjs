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
// Sound is rendered in the same run (src/audio/recordAudio.ts): the page's
// own Web Audio, on an offline context stepped with the world, so thunder
// lands on its flash. It comes out in segments of a few minutes, joined here
// with crossfades at quiet moments, then brought to a steady sleep level
// (about -22 LUFS) with the loud peaks (close thunder, the train horn) capped.
//
// --hold snow (or fire, rain, storm) records a held sky instead of the
// world's own weather: the weather stays put all night while the world's
// visitors carry on. The ground is never bare then, so slices can't hide
// their joins on it: instead every slice warms up longer (10 minutes, so its
// snow is already lying), slices are cut at quiet moments, and each join is
// a 2-second crossfade (only those seconds are encoded again).
//
// Writes <name>.mp4, <name>.chapters.txt, <name>.description.txt and <name>.json.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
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
  allowNegative: true, // --no-sound, --no-gpu
  options: {
    night: { type: 'string', default: '1' },
    from: { type: 'string' },
    hours: { type: 'string' },
    minutes: { type: 'string' },
    size: { type: 'string', default: '1920x1080' },
    workers: { type: 'string', default: '4' },
    split: { type: 'string', default: 'cycles' }, // 'cycles' (invisible joins) or 'anywhere' (benchmarks)
    warmup: { type: 'string' }, // seconds; default 30, or 600 with --hold
    hold: { type: 'string' }, // snow, fire, rain or storm: a held sky
    encoder: { type: 'string', default: 'x264' }, // x264 or qsv
    out: { type: 'string', default: path.join(ROOT, 'renders') },
    name: { type: 'string' },
    url: { type: 'string' }, // a running site; otherwise build and serve dist/
    gpu: { type: 'boolean', default: true },
    sound: { type: 'boolean', default: true },
    segment: { type: 'string', default: '5' }, // minutes of sound per offline segment
    loudness: { type: 'string', default: '-22' }, // LUFS
    resume: { type: 'boolean', default: false }, // keep finished slices from an earlier run with the same --name
    'plan-workers': { type: 'string' }, // with --resume: the --workers the earlier run used (default: --workers)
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
  --hold snow           hold the sky all night: snow, fire, rain or storm
  --warmup 30           seconds run before each slice and thrown away (600 with --hold)
  --encoder x264        or qsv (Intel Quick Sync)
  --out renders/        where the video, chapters and description go
  --url http://...      record a site that's already running
  --no-sound            picture only
  --segment 5           minutes of sound per offline segment
  --loudness -22        target LUFS (YouTube sleep videos: about -24 to -20)
  --resume              keep the slices an earlier run with the same --name finished;
                        the rest are cut again at cycle starts across --workers browsers
  --plan-workers 4      with --resume: the --workers the earlier run used`)
  process.exit(args.help ? 0 : 1)
}

const HELD = {
  snow: { query: { world: 'snow', moon: '1' }, phase: 'snow' },
  fire: { query: { world: 'ember', moon: '1' }, phase: 'calm', fire: true },
  rain: { query: { world: 'rain', moon: '1' }, phase: 'rain' },
  storm: { query: { world: 'rain', moon: '1', storm: '1' }, phase: 'storm' },
}
const held = args.hold ? HELD[args.hold] : null
if (args.hold && !held) throw new Error(`--hold ${args.hold}: snow, fire, rain or storm`)
const warmupSeconds = Number(args.warmup ?? (held ? 600 : 30))
/** Frames each held-sky join is crossfaded over (slices render this much past their end). */
const JOIN_FRAMES = held ? 2 * FPS : 0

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

/**
 * Could the ground still carry something from earlier? Snow from a recent fall
 * (the deepest thaws within about 42 minutes), or the scar of a fire: a dry
 * front's strike leaves one for about 35 minutes, a storm's for about 12.
 */
function groundMarkedAt(time) {
  for (let t = time - 45 * MINUTE; t <= time; t += MINUTE) {
    const phase = plan.weatherAt(t).phase
    if (phase === 'snow' || phase === 'thundersnow') return true
    // Embers leave a burnt scar that takes about half an hour to fade.
    if (phase === 'ember' && time - t <= 40 * MINUTE) return true
    if ((phase === 'storm' || phase === 'sleet') && time - t <= 15 * MINUTE) return true
  }
  return plan.eventsBetween(time - 40 * MINUTE, time).some((event) => event.type === 'sky' && event.sky.kind === 'dry-strike')
}

/** Frames that split [startFrame, endFrame) into about `pieces` slices, each cut where a cycle begins. */
function cutsBetween(startFrame, endFrame, pieces) {
  const cuts = new Set()
  for (let k = 1; k < pieces; k += 1) {
    const target = from + (startFrame + (k * (endFrame - startFrame)) / pieces) * FRAME
    let at = target
    if (held) {
      // Nothing on screen across the crossfade: look for the nearest quiet minute.
      for (let offset = 0; offset <= 20 * MINUTE; offset += MINUTE) {
        const found = [target + offset, target - offset].find((t) => quietAt(t) && quietAt(t + JOIN_FRAMES * FRAME))
        if (found !== undefined) { at = found; break }
      }
    } else if (args.split === 'cycles') {
      // A slice starts on bare ground, so don't cut while snow or a scar could be lying.
      const [start, end] = cycleBounds(target)
      const near = target - start <= end - target ? start : end
      const far = near === start ? end : start
      at = groundMarkedAt(near) && !groundMarkedAt(far) ? far : near
    }
    const frame = Math.round((at - from) / FRAME)
    if (frame > startFrame + FPS * 60 && frame < endFrame - FPS * 60) cuts.add(frame)
  }
  const edges = [startFrame, ...[...cuts].sort((a, b) => a - b), endFrame]
  return edges.slice(0, -1).map((start, i) => ({ start, end: edges[i + 1] }))
}

function slices(workers = Number(args.workers)) {
  return cutsBetween(0, totalFrames, Math.max(1, Math.floor(workers))).map((slice, index) => ({ index: String(index).padStart(3, '0'), ...slice }))
}

// --- Where the sound's segments join ------------------------------------------
// At a quiet moment: no storm (thunder is the page's own, not in the plan),
// nothing under way and nothing about to start, so a crossfade only ever
// blends two copies of the same steady bed.

const SAMPLES_PER_FRAME = 1600 // 48 kHz / 30 fps

// The Christmas midnight bells aren't in the plan: they ring at the browser's
// local midnight going into 25 December (src/alive/ChristmasBells.tsx), and
// last about a minute and a half. The browser here keeps this machine's zone.
function christmasBellsNear(time) {
  const midnight = new Date(new Date(time).getFullYear(), 11, 25).getTime()
  return time > midnight - 10_000 && time < midnight + 100_000
}

function quietAt(time) {
  if (christmasBellsNear(time)) return false
  if (world.isStormy(plan.weatherAt(time).phase) || world.isStormy(plan.weatherAt(time + 8_000).phase)) return false
  return plan.worldAt(time).active.length === 0 && plan.eventsBetween(time, time + 8_000).length === 0
}

/** Frames where this slice's sound segments begin: the first at the warm-up, then about every --segment minutes. */
function soundSeams(slice, warmupFrames) {
  const every = Math.round((Number(args.segment) * MINUTE) / FRAME)
  const seams = [slice.start - warmupFrames]
  for (let target = slice.start + every; target < slice.end - FPS * 60; target += every) {
    let found = null
    for (let offset = 0; offset <= FPS * 120 && found === null; offset += FPS) {
      for (const frame of [target + offset, target - offset]) {
        if (frame > seams[seams.length - 1] + FPS * 60 && frame < slice.end - FPS * 30 && quietAt(from + frame * FRAME)) { found = frame; break }
      }
    }
    seams.push(found ?? target)
    target = seams[seams.length - 1]
  }
  return seams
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
  const browser = await chromium.launch({ args: [...(args.gpu ? ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] : []), '--disable-gpu-vsync', '--disable-frame-rate-limit'] })
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const warmupFrames = Math.round((warmupSeconds * 1000) / FRAME)
    const startsAt = from + (slice.start - warmupFrames) * FRAME
    const query = new URLSearchParams({ ...(held ? held.query : { world: 'black', alive: '1' }), night, time: 'manual', timeStart: new Date(startsAt).toISOString(), record: '1', ...(args.sound ? { sound: '1' } : {}) })
    await page.goto(`${site.url}/?${query}`)
    await page.waitForSelector('html[data-tqw-booted="1"]', { timeout: 60_000 })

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
        await window.__tqwAudio?.advance() // and render the sound up to now
      }
    })

    // Sound segments: begin one, and at each seam finish it, save it, begin the next.
    const seams = args.sound ? soundSeams(slice, warmupFrames) : []
    const segments = []
    const beginSegment = async (i) => {
      const length = ((seams[i + 1] ?? slice.end) - seams[i]) * FRAME / 1000
      await page.evaluate((seconds) => window.__tqwAudio.begin(seconds), length)
    }
    const endSegment = async (i) => {
      await page.evaluate(() => window.__tqwAudio.end())
      const parts = []
      for (;;) {
        const part = await page.evaluate(() => window.__tqwAudio.take())
        if (!part) break
        parts.push(Buffer.from(part.base64, 'base64'))
        if (part.last) break
      }
      const pcm = soundFile(dir, slice, i)
      await writeFile(pcm, Buffer.concat(parts))
      segments.push({ file: pcm, beginFrame: seams[i], ownFrom: Math.max(seams[i], slice.start), ownTo: seams[i + 1] ?? slice.end })
    }
    if (args.sound) await beginSegment(0)

    // Warm up, unrecorded, so the slice opens on a settled world (and settled sound).
    for (let done = 0; done < warmupFrames; done += 30) {
      await page.evaluate(async ([count, frame]) => { for (let i = 0; i < count; i += 1) await window.__tqwFrame(frame) }, [Math.min(30, warmupFrames - done), FRAME])
    }

    const file = path.join(dir, `slice-${slice.index}.mp4`)
    // Held skies: run on past the end for the crossfade into the next slice,
    // with keyframes where the joins will be cut, so the rest is only copied.
    const overlap = slice.end < totalFrames ? JOIN_FRAMES : 0
    const keyframes = held ? ['-force_key_frames', `expr:eq(n,${JOIN_FRAMES})+eq(n,${slice.end - slice.start})`] : []
    const videoEncoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', ...ENCODERS[args.encoder], ...keyframes, '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] })
    const videoDone = once(videoEncoder, 'exit')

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
    let seam = 1
    for (let frame = slice.start; frame < slice.end + overlap; frame += 1) {
      if (seams[seam] === frame) {
        await endSegment(seam - 1)
        await beginSegment(seam)
        seam += 1
      }
      const next = new Promise((resolve) => {
        waiting = resolve
        setTimeout(() => { if (waiting === resolve) { waiting = null; resolve(null) } }, 2_000)
      })
      await page.evaluate((ms) => window.__tqwFrame(ms), FRAME)
      const jpeg = (await next) ?? last
      if (!jpeg) continue
      if (jpeg === last) reused += 1
      last = jpeg
      if (!videoEncoder.stdin.write(jpeg)) await once(videoEncoder.stdin, 'drain')
      if (frame < slice.end) progress.done += 1
    }
    await cdp.send('Page.stopScreencast').catch(() => {})
    if (args.sound) await endSegment(seam - 1)
    videoEncoder.stdin.end()
    const [code] = await videoDone
    if (code !== 0) throw new Error(`ffmpeg failed on slice ${slice.index}`)
    if (errors.length > 0) console.warn(`slice ${slice.index}: page errors:`, errors.slice(0, 3))
    await writeFile(path.join(dir, `slice-${slice.index}.done`), JSON.stringify(slice))
    return { slice, file, reused, segments }
  } finally {
    await browser.close()
  }
}

function soundFile(dir, slice, i) {
  return path.join(dir, `slice-${slice.index}-sound-${String(i).padStart(3, '0')}.pcm`)
}

/**
 * A slice an earlier run finished: its video, and every sound segment at full
 * length. (Runs before markers existed left none; their sound files tell.)
 */
async function finishedSlice(slice, dir) {
  const file = path.join(dir, `slice-${slice.index}.mp4`)
  const warmupFrames = Math.round((warmupSeconds * 1000) / FRAME)
  const seams = args.sound ? soundSeams(slice, warmupFrames) : []
  const marked = await stat(path.join(dir, `slice-${slice.index}.done`)).then(() => true, () => false)
  if (!(await stat(file).then((s) => s.size > 0, () => false))) return null
  const segments = []
  for (let i = 0; i < seams.length; i += 1) {
    const pcm = soundFile(dir, slice, i)
    const ownTo = seams[i + 1] ?? slice.end
    const size = await stat(pcm).then((s) => s.size, () => 0)
    if (size < (ownTo - seams[i]) * SAMPLES_PER_FRAME * 4) return null
    segments.push({ file: pcm, beginFrame: seams[i], ownFrom: Math.max(seams[i], slice.start), ownTo })
  }
  if (!marked && !args.sound) return null
  return { slice, file, reused: 0, segments }
}

// --- Sound: join the segments, measure, level ----------------------------------

async function ffmpeg(ffArgs, what) {
  const child = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...ffArgs], { stdio: 'inherit' })
  const [code] = await once(child, 'exit')
  if (code !== 0) throw new Error(`ffmpeg failed ${what}`)
}

const HOLD_SECONDS = 2 // a new segment's beds are still fading in: keep the old one alone
const CROSSFADE_SECONDS = 2

/** Every segment's own stretch, in order, each new one crossfaded in over the previous one's tail. */
async function joinSound(segments, file) {
  const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'flac', file], { stdio: ['pipe', 'inherit', 'inherit'] })
  const encoded = once(encoder, 'exit')
  const write = async (samples) => {
    if (!encoder.stdin.write(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength))) await once(encoder.stdin, 'drain')
  }
  let tail = null
  const hold = HOLD_SECONDS * 48_000
  const fade = CROSSFADE_SECONDS * 48_000
  for (const segment of [...segments].sort((a, b) => a.ownFrom - b.ownFrom)) {
    const bytes = await readFile(segment.file)
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
    const from = (segment.ownFrom - segment.beginFrame) * SAMPLES_PER_FRAME
    const to = (segment.ownTo - segment.beginFrame) * SAMPLES_PER_FRAME
    const own = pcm.slice(from * 2, to * 2)
    if (tail) {
      const frames = Math.min(own.length / 2, tail.length / 2, hold + fade)
      for (let i = 0; i < frames; i += 1) {
        const k = i < hold ? 0 : Math.sin(((i - hold) / fade) * (Math.PI / 2))
        const j = i < hold ? 1 : Math.cos(((i - hold) / fade) * (Math.PI / 2))
        for (let c = 0; c < 2; c += 1) own[i * 2 + c] = Math.max(-32768, Math.min(32767, Math.round(tail[i * 2 + c] * j + own[i * 2 + c] * k)))
      }
    }
    await write(own)
    tail = pcm.slice(to * 2, (to + hold + fade) * 2)
    await rm(segment.file)
  }
  encoder.stdin.end()
  const [code] = await encoded
  if (code !== 0) throw new Error('ffmpeg failed encoding the sound')
}

async function measureLoudness(file) {
  const child = spawn('ffmpeg', ['-hide_banner', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] })
  let log = ''
  child.stderr.on('data', (chunk) => { log += chunk })
  await once(child, 'exit')
  const json = log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1)
  return JSON.parse(json)
}

// --- The night -------------------------------------------------------------------

const name = args.name ?? `night-${night}-${new Date(from).toISOString().slice(0, 16).replace(/[:T]/g, '')}-${Math.round(duration / MINUTE)}m${height > width ? '-vertical' : ''}`
const outDir = path.resolve(args.out)
const sliceDir = path.join(outDir, `.slices-${name}`)
await mkdir(sliceDir, { recursive: true })

// The Christmas bells ring at local midnight (src/alive/ChristmasBells.tsx).
const christmasMidnight = new Date(new Date(from).getFullYear(), 11, 25).getTime()
const extra = christmasMidnight > from && christmasMidnight < to ? [{ at: christmasMidnight, title: 'Midnight bells' }] : []
const chapters = world.chaptersFor(plan, from, to, { held: held ? { phase: held.phase, fire: held.fire } : undefined, extra })
const chapterList = world.chapterText(chapters, from)
const shower = world.showerAt(from + duration / 2)
const description = [
  `thisquiet.world/?night=${night}: open this same night in your browser.`,
  '',
  shower ? `Recorded on the night of ${shower.shower.name}.` : null,
  chapterList ? `${chapterList}\n` : null,
].filter((line) => line !== null).join('\n')

const plannedSlices = slices(args.resume ? Number(args['plan-workers'] ?? args.workers) : Number(args.workers))
const kept = []
let toRender = plannedSlices
if (args.resume) {
  const unfinished = []
  for (const slice of plannedSlices) {
    const done = await finishedSlice(slice, sliceDir)
    if (done) kept.push(done)
    else unfinished.push(slice)
  }
  const pieces = Math.max(1, Math.floor(Number(args.workers) / Math.max(1, unfinished.length)))
  toRender = unfinished.flatMap((slice) => {
    const parts = cutsBetween(slice.start, slice.end, pieces)
    return parts.map((part, i) => ({ index: parts.length > 1 ? `${slice.index}${String.fromCharCode(97 + i)}` : slice.index, ...part }))
  })
  for (const slice of toRender) {
    for (const old of await readdir(sliceDir)) if (old.startsWith(`slice-${slice.index}.`) || old.startsWith(`slice-${slice.index}-`)) await rm(path.join(sliceDir, old))
  }
  console.log(`Resuming: keeping slice(s) ${kept.map((r) => r.slice.index).join(', ') || 'none'}; rendering ${toRender.map((s) => `${s.index} (${world.timestamp(s.start * FRAME)}–${world.timestamp(s.end * FRAME)})`).join(', ')}`)
}
const framesToRender = toRender.reduce((sum, s) => sum + s.end - s.start, 0)
console.log(`Night ${night}, ${new Date(from).toISOString()} for ${world.timestamp(duration)}: ${totalFrames} frames at ${width}x${height}, ${plannedSlices.length} slice(s)`)
console.log(`${chapters.length} chapters${chapters.some((c) => c.veryRare) ? ' (with a very rare sighting!)' : ''}`)

const site = await startSite()
const progress = { done: 0 }
const started = Date.now()
const report = setInterval(() => {
  const seconds = (Date.now() - started) / 1000
  const speed = (progress.done * FRAME) / 1000 / seconds
  const left = ((framesToRender - progress.done) * FRAME) / 1000 / Math.max(speed, 0.001)
  console.log(`${((progress.done / framesToRender) * 100).toFixed(1)}%  ${speed.toFixed(2)}x real time  about ${world.timestamp(left * 1000)} left`)
}, 15_000)

let results
try {
  results = [...kept, ...await Promise.all(toRender.map((slice) => renderSlice(site, slice, sliceDir, progress)))].sort((a, b) => a.slice.start - b.slice.start)
} finally {
  clearInterval(report)
  site.stop()
}

const listFile = path.join(sliceDir, 'slices.txt')
await writeFile(listFile, results.map((r) => `file '${r.file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
const video = path.join(outDir, `${name}.mp4`)
const picture = args.sound ? path.join(sliceDir, 'picture.mp4') : video
if (held && results.length > 1) {
  // Each slice's own frames, copied, with a crossfade encoded at every join.
  const parts = []
  for (const [k, r] of results.entries()) {
    const length = r.slice.end - r.slice.start
    const skip = k > 0 ? JOIN_FRAMES : 0
    const body = path.join(sliceDir, `body-${r.slice.index}.mp4`)
    // Cut exactly on the keyframe (a hair later would drop the frame on it).
    await ffmpeg([...(skip ? ['-ss', (skip / FPS).toFixed(4)] : []), '-i', r.file, '-frames:v', String(length - skip), '-c', 'copy', '-an', body], `cutting slice ${r.slice.index}`)
    parts.push(body)
    const next = results[k + 1]
    if (!next) continue
    const join = path.join(sliceDir, `join-${r.slice.index}.mp4`)
    await ffmpeg([
      '-ss', (length / FPS).toFixed(4), '-i', r.file, '-i', next.file,
      '-filter_complex', `[0:v]trim=end_frame=${JOIN_FRAMES},setpts=PTS-STARTPTS[a];[1:v]trim=end_frame=${JOIN_FRAMES},setpts=PTS-STARTPTS[b];[a][b]xfade=transition=fade:duration=${JOIN_FRAMES / FPS}:offset=0,format=yuv420p[v]`,
      '-map', '[v]', '-frames:v', String(JOIN_FRAMES), ...ENCODERS[args.encoder], '-r', String(FPS), join,
    ], `crossfading into slice ${next.slice.index}`)
    parts.push(join)
  }
  await writeFile(listFile, parts.map((file) => `file '${file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
}
await ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', picture], 'joining the slices')

let loudness = null
if (args.sound) {
  const sound = path.join(sliceDir, 'sound.flac')
  await joinSound(results.flatMap((r) => r.segments), sound)
  loudness = await measureLoudness(sound)
  const gain = Number(args.loudness) - loudness.input_i
  console.log(`Sound: ${loudness.input_i} LUFS measured, ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB to ${args.loudness}, peaks capped at -2 dBFS`)
  await ffmpeg([
    '-i', picture, '-i', sound,
    '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.79:attack=5:release=400:level=disabled`,
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video,
  ], 'adding the sound')
}
await rm(sliceDir, { recursive: true, force: true })

const seconds = (Date.now() - started) / 1000
await writeFile(path.join(outDir, `${name}.chapters.txt`), `${chapterList}\n`)
await writeFile(path.join(outDir, `${name}.description.txt`), `${description}\n`)
await writeFile(path.join(outDir, `${name}.json`), JSON.stringify({
  night, seed: seed.seed, epoch: seed.epoch, from: new Date(from).toISOString(), to: new Date(to).toISOString(),
  frames: totalFrames, fps: FPS, size: `${width}x${height}`, slices: results.map((r) => r.slice), renderSeconds: Math.round(seconds),
  timesRealTime: +((duration / 1000) / seconds).toFixed(2), reusedFrames: results.reduce((sum, r) => sum + r.reused, 0), chapters,
  sound: loudness ? { measuredLufs: Number(loudness.input_i), targetLufs: Number(args.loudness), segments: results.flatMap((r) => r.segments).map(({ beginFrame, ownFrom, ownTo }) => ({ beginFrame, ownFrom, ownTo })) } : null,
}, null, 2))
console.log(`Done in ${world.timestamp(seconds * 1000)} (${((duration / 1000) / seconds).toFixed(2)}x real time): ${video}`)

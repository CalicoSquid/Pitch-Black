// The calendar's visitors (see world/seasons.ts), drawn and heard.
//
// The sleigh: lights in the dark, as always. A small red light leads, a
// lantern swings on the sleigh, and a little glitter falls behind it. The
// reindeer are only faint shapes against the night, and the bells come and
// go as it passes over.
//
// Fireworks: a town somewhere beyond the far hills, seeing in its new year.
// Small, distant bursts above the ridge, and their thumps arriving a couple
// of seconds after each flash, the way distant fireworks do.
//
// Everything is worked out from the event id and the time since it began, so
// a recording draws the same frame however fast it's rendered.

import { loadPitchAudioAsset } from '../audio/audioAssets'
import { getPitchAudio, getPitchAudioTransientGeneration, getPitchAudioTransientOutput } from '../audio/pitchAudio'
import { distantRidgeY, skylineY } from '../world/distantLandscape'
import { holdLandLight } from '../world/landLight'
import { sleighDrops } from '../world/christmas'

export const SLEIGH_MS = 24_000
export const FIREWORKS_MS = 84_000

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))
const smoothStep = (value: number) => {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

/** mulberry32: a seeded sequence, so every sleigh and show is its own and repeatable. */
function seeded(seed: number) {
  let state = (seed * 2654435761) | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hashFrac = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

// --- The sleigh -------------------------------------------------------------

const SLEIGH_ENTER = 1_500
const SLEIGH_CROSS = 21_000

type SleighFlight = { direction: number; baseY: number; arc: number }

function sleighFlight(id: number): SleighFlight {
  const random = seeded(id * 7 + 3)
  return { direction: random() < 0.5 ? 1 : -1, baseY: 0.1 + random() * 0.13, arc: 0.025 + random() * 0.035 }
}

/** Where the front of the team is, p from 0 (off one edge) to 1 (off the other). */
function sleighPoint(flight: SleighFlight, width: number, height: number, p: number) {
  const span = width * 1.24
  const x = flight.direction > 0 ? -width * 0.12 + span * p : width * 1.12 - span * p
  const y = height * (flight.baseY - flight.arc * Math.sin(Math.PI * clamp01(p)))
  return { x, y }
}

function drawReindeer(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, facing: number, gallop: number, alpha: number) {
  // A faint shape caught by the moon: body, neck and head, antlers, legs.
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(facing, 1)
  ctx.fillStyle = `rgba(158,168,184,${alpha})`
  ctx.strokeStyle = `rgba(158,168,184,${alpha})`
  ctx.lineWidth = Math.max(0.6, u * 0.16)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.ellipse(0, 0, u * 0.62, u * 0.24, -0.05, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(u * 0.45, -u * 0.08)
  ctx.lineTo(u * 0.78, -u * 0.42)
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(u * 0.86, -u * 0.44, u * 0.16, u * 0.1, 0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = Math.max(0.5, u * 0.09)
  ctx.beginPath()
  ctx.moveTo(u * 0.8, -u * 0.52)
  ctx.lineTo(u * 0.7, -u * 0.82)
  ctx.lineTo(u * 0.58, -u * 0.9)
  ctx.moveTo(u * 0.72, -u * 0.74)
  ctx.lineTo(u * 0.84, -u * 0.9)
  ctx.stroke()
  // Legs reach and tuck: a flying gallop.
  ctx.lineWidth = Math.max(0.5, u * 0.11)
  const reach = Math.sin(gallop) * 0.32
  ctx.beginPath()
  ctx.moveTo(u * 0.36, u * 0.14)
  ctx.lineTo(u * (0.36 + reach * 0.9), u * 0.56)
  ctx.moveTo(-u * 0.4, u * 0.12)
  ctx.lineTo(-u * (0.4 + reach * 0.9), u * 0.54)
  ctx.stroke()
  ctx.restore()
}

export function drawSleigh(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  if (elapsed < 0 || elapsed > SLEIGH_MS) return
  const flight = sleighFlight(id)
  const presence = smoothStep(elapsed / 2_500) * smoothStep((SLEIGH_MS - elapsed) / 2_500)
  if (presence <= 0.001) return
  const u = Math.max(3.4, Math.min(10, height * 0.0068))
  const span = width * 1.24
  const p = (elapsed - SLEIGH_ENTER) / SLEIGH_CROSS
  // Each part follows the path the leader took: the team curves as one.
  const behind = (pixels: number) => sleighPoint(flight, width, height, p - pixels / span)
  const facing = flight.direction
  const gallop = elapsed * 0.0105

  ctx.save()
  ctx.globalCompositeOperation = 'screen'

  // Glitter falling behind the sleigh: specks shed along the path, drifting
  // down and winking out. Indexed by when each was shed, so they stay put.
  const SHED_EVERY = 85
  const lastShed = Math.floor(elapsed / SHED_EVERY)
  for (let k = 0; k < 34; k += 1) {
    const index = lastShed - k
    if (index < 0) break
    const age = elapsed - index * SHED_EVERY
    const life = 1 - age / (34 * SHED_EVERY)
    if (life <= 0) continue
    const shedAt = sleighPoint(flight, width, height, (index * SHED_EVERY - SLEIGH_ENTER) / SLEIGH_CROSS - (13.2 * u) / span)
    const jx = (hashFrac(index * 3.1 + id) - 0.5) * u * 1.4
    const fall = (age / 1000) * u * (1.2 + hashFrac(index * 5.3) * 1.6)
    const twinkle = 0.55 + 0.45 * Math.sin(age * 0.02 + index)
    const alpha = presence * life * life * twinkle * 0.7
    ctx.fillStyle = `rgba(255,236,190,${alpha})`
    const size = Math.max(0.7, u * 0.13) * (0.6 + hashFrac(index * 7.7) * 0.7)
    ctx.fillRect(shedAt.x + jx - size / 2, shedAt.y + u * 0.3 + fall - size / 2, size, size)
  }

  // The harness: a thread of a line, barely there.
  const sleighAt = behind(13.2 * u)
  const firstPair = behind(2.6 * u)
  ctx.strokeStyle = `rgba(170,176,188,${0.1 * presence})`
  ctx.lineWidth = Math.max(0.4, u * 0.06)
  ctx.beginPath()
  ctx.moveTo(sleighAt.x + facing * u * 0.8, sleighAt.y - u * 0.1)
  for (let s = 9; s >= 2.6; s -= 2.6) {
    const point = behind(s * u)
    ctx.lineTo(point.x, point.y + u * 0.05)
  }
  ctx.lineTo(firstPair.x, firstPair.y)
  ctx.stroke()

  // Four pairs, then the one in front with the light.
  for (let pair = 4; pair >= 1; pair -= 1) {
    const at = behind(pair * 2.6 * u)
    drawReindeer(ctx, at.x, at.y + u * 0.32, u, facing, gallop + pair * 0.9 + 0.5, 0.15 * presence)
    drawReindeer(ctx, at.x - facing * u * 0.25, at.y, u, facing, gallop + pair * 0.9, 0.2 * presence)
  }
  const lead = behind(0)
  drawReindeer(ctx, lead.x, lead.y, u, facing, gallop - 0.6, 0.22 * presence)

  // The red nose: the brightest thing up there, glowing softly.
  const nose = { x: lead.x + facing * u * 1.02, y: lead.y - u * 0.4 }
  const pulse = 0.82 + 0.18 * Math.sin(elapsed * 0.004)
  const glowRadius = u * 2.6
  const glow = ctx.createRadialGradient(nose.x, nose.y, 0, nose.x, nose.y, glowRadius)
  glow.addColorStop(0, `rgba(255,90,70,${0.42 * presence * pulse})`)
  glow.addColorStop(0.35, `rgba(240,60,50,${0.13 * presence * pulse})`)
  glow.addColorStop(1, 'rgba(200,40,40,0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(nose.x, nose.y, glowRadius, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = `rgba(255,120,100,${0.95 * presence})`
  ctx.beginPath()
  ctx.arc(nose.x, nose.y, Math.max(0.9, u * 0.17), 0, Math.PI * 2)
  ctx.fill()

  // The sleigh: a dark curl of a shape, a rider, a sack, and its lantern.
  ctx.save()
  ctx.translate(sleighAt.x, sleighAt.y)
  ctx.scale(facing, 1)
  ctx.fillStyle = `rgba(150,140,140,${0.22 * presence})`
  ctx.beginPath()
  ctx.moveTo(-u * 1.3, -u * 0.5)
  ctx.lineTo(u * 0.9, -u * 0.35)
  ctx.quadraticCurveTo(u * 1.25, -u * 0.35, u * 1.15, u * 0.15)
  ctx.lineTo(-u * 1.1, u * 0.2)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = `rgba(170,160,150,${0.2 * presence})`
  ctx.lineWidth = Math.max(0.5, u * 0.1)
  ctx.beginPath()
  ctx.moveTo(-u * 1.35, u * 0.42)
  ctx.lineTo(u * 1.05, u * 0.42)
  ctx.quadraticCurveTo(u * 1.6, u * 0.42, u * 1.5, -u * 0.05)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(u * 0.15, -u * 0.78, u * 0.42, 0, Math.PI * 2)
  ctx.arc(-u * 0.75, -u * 0.72, u * 0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  if (sleighDrops(id)) drawDropped(ctx, width, height, elapsed, id, flight, u, presence)

  const lantern = { x: sleighAt.x + facing * u * 1.35, y: sleighAt.y - u * 0.55 + Math.sin(elapsed * 0.006) * u * 0.08 }
  const warm = ctx.createRadialGradient(lantern.x, lantern.y, 0, lantern.x, lantern.y, u * 3.2)
  warm.addColorStop(0, `rgba(255,214,140,${0.36 * presence})`)
  warm.addColorStop(0.4, `rgba(255,180,100,${0.09 * presence})`)
  warm.addColorStop(1, 'rgba(255,170,90,0)')
  ctx.fillStyle = warm
  ctx.beginPath()
  ctx.arc(lantern.x, lantern.y, u * 3.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = `rgba(255,232,180,${0.9 * presence})`
  ctx.beginPath()
  ctx.arc(lantern.x, lantern.y, Math.max(0.8, u * 0.14), 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

// Something falls off the sleigh (christmas.ts): a small warm light tumbling
// down from the sack, slipping behind the far hills, and glowing there a
// while, softer and softer, until the snow has it.

type Drop = { at: number; points: { t: number; x: number; y: number }[]; landX: number; landY: number; landedAt: number }

const dropCache = new Map<string, Drop>()

function droppedPath(width: number, height: number, id: number, flight: SleighFlight, u: number): Drop {
  const key = `${id}:${width}x${height}`
  const cached = dropCache.get(key)
  if (cached) return cached
  // Somewhere over the middle of the crossing.
  const at = SLEIGH_ENTER + SLEIGH_CROSS * (0.3 + hashFrac(id * 2.9 + 0.4) * 0.22)
  const span = width * 1.24
  const start = sleighPoint(flight, width, height, (at - SLEIGH_ENTER) / SLEIGH_CROSS - (13.2 * u + u) / span)
  // It leaves with the sleigh's speed, slows in the air, and falls.
  let vx = flight.direction * span / SLEIGH_CROSS * 1000 * 0.8
  let vy = -height * 0.012
  const gravity = height * 0.085
  let x = start.x
  let y = start.y - u * 0.6
  const points = [{ t: 0, x, y }]
  const step = 0.05
  let t = 0
  for (let i = 0; i < 200; i += 1) {
    vx *= Math.exp(-step / 1.6)
    vy += gravity * step
    x += vx * step
    y += vy * step
    t += step
    points.push({ t: t * 1000, x, y })
    // Gone behind the ridge, a little way down the far side.
    if (y > skylineY(x, width, height) + u * 2.5) break
  }
  const last = points[points.length - 1]
  const drop = { at, points, landX: last.x, landY: skylineY(last.x, width, height), landedAt: at + last.t }
  if (dropCache.size > 16) dropCache.clear()
  dropCache.set(key, drop)
  return drop
}

function drawDropped(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number, flight: SleighFlight, u: number, presence: number) {
  const drop = droppedPath(width, height, id, flight, u)
  if (elapsed < drop.at) return
  ctx.save()
  clipToSky(ctx, width, height)
  ctx.globalCompositeOperation = 'screen'
  const age = elapsed - drop.at
  const { points } = drop
  if (elapsed < drop.landedAt + 400) {
    const index = Math.min(points.length - 1, Math.floor(age / 50))
    const here = points[index]
    // A short trail of sparks behind it.
    for (let k = 1; k <= 8; k += 1) {
      const back = points[Math.max(0, index - k)]
      const a = presence * 0.32 * (1 - k / 9) * (0.6 + 0.4 * hashFrac(index * 1.7 + k))
      ctx.fillStyle = `rgba(255,214,150,${a.toFixed(3)})`
      const size = Math.max(0.6, u * 0.12)
      ctx.fillRect(back.x - size / 2, back.y - size / 2, size, size)
    }
    // The thing itself, turning over as it falls: its light swings.
    const tumble = 0.7 + 0.3 * Math.sin(age * 0.012)
    const radius = u * 1.6
    const glow = ctx.createRadialGradient(here.x, here.y, 0, here.x, here.y, radius)
    glow.addColorStop(0, `rgba(255,206,130,${(0.45 * presence * tumble).toFixed(3)})`)
    glow.addColorStop(0.4, `rgba(255,150,90,${(0.12 * presence * tumble).toFixed(3)})`)
    glow.addColorStop(1, 'rgba(255,140,80,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(here.x, here.y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = `rgba(255,236,196,${(0.9 * presence).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(here.x, here.y, Math.max(0.8, u * 0.16), 0, Math.PI * 2)
    ctx.fill()
  }
  // Landed: a glow from behind the hill, then less of it, and less, as the
  // snow covers it over.
  const since = elapsed - drop.landedAt
  if (since > 0) {
    const rise = smoothStep(since / 700)
    const fade = Math.pow(clamp01(1 - since / 9_500), 1.6)
    const flicker = 0.85 + 0.15 * Math.sin(since * 0.009 + id) * Math.sin(since * 0.0041)
    const level = rise * fade * flicker * presence
    if (level > 0.002) {
      const radius = u * (5 + 2 * fade)
      const glow = ctx.createRadialGradient(drop.landX, drop.landY + u * 1.2, 0, drop.landX, drop.landY + u * 1.2, radius)
      glow.addColorStop(0, `rgba(255,196,120,${(0.34 * level).toFixed(3)})`)
      glow.addColorStop(0.45, `rgba(255,160,96,${(0.1 * level).toFixed(3)})`)
      glow.addColorStop(1, 'rgba(255,150,90,0)')
      ctx.fillStyle = glow
      ctx.fillRect(drop.landX - radius, drop.landY + u * 1.2 - radius, radius * 2, radius * 2)
    }
  }
  ctx.restore()
}

/** The sleigh's direction, for panning its bells. */
export function sleighDirection(id: number) {
  return sleighFlight(id).direction
}

// Sleigh bells: a recorded-sounding take (ElevenLabs, see AUDIO_SOURCES.md),
// swelling as the sleigh passes over and panning across with it. If the file
// can't load, small bells made here stand in.

export const SLEIGH_BELLS_FILE = 'sleigh-bells-el-v1.mp3'

const bellHits = new WeakMap<BaseAudioContext, Float32Array[]>()
const BELL_PITCHES = [2349, 2637, 2960, 3136, 3520]

function bellHitsFor(ac: BaseAudioContext) {
  const cached = bellHits.get(ac)
  if (cached) return cached
  const rate = ac.sampleRate
  const hits = BELL_PITCHES.map((pitch) => {
    const length = Math.floor(rate * 0.32)
    const hit = new Float32Array(length)
    // A small bell: an inharmonic strike that rings briefly.
    const partials = [[1, 1, 0.16], [2.76, 0.45, 0.07], [5.4, 0.22, 0.035], [8.93, 0.1, 0.02]] as const
    for (let i = 0; i < length; i += 1) {
      const t = i / rate
      let sample = 0
      for (const [ratio, level, decay] of partials) sample += Math.sin(2 * Math.PI * pitch * ratio * t) * level * Math.exp(-t / decay)
      hit[i] = sample * Math.min(1, t / 0.0015) * 0.35
    }
    return hit
  })
  bellHits.set(ac, hits)
  return hits
}

/** Fetch the bells ahead of time, so they're ready when the sleigh appears. */
export function primeSleighBells(soundOn: boolean) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (ac) void loadPitchAudioAsset(ac, SLEIGH_BELLS_FILE).catch(() => undefined)
}

export function playSleighBells(soundOn: boolean, id: number, isEventCurrent: () => boolean = () => true) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (!ac) return
  const generation = getPitchAudioTransientGeneration()
  void loadPitchAudioAsset(ac, SLEIGH_BELLS_FILE)
    .then((buffer) => {
      if (ac.state !== 'running' || !isEventCurrent() || generation !== getPitchAudioTransientGeneration()) return
      passOverhead(ac, buffer, id, 0.15)
    })
    .catch(() => {
      if (isEventCurrent()) passOverhead(ac, madeBells(ac, id), id, 0.085)
    })
}

/** Play bells as the sleigh crosses: far, nearer overhead, far again, left to right. */
function passOverhead(ac: AudioContext, buffer: AudioBuffer, id: number, peak: number) {
  const seconds = buffer.duration
  const source = ac.createBufferSource()
  const filter = ac.createBiquadFilter()
  const gain = ac.createGain()
  const pan = ac.createStereoPanner()
  source.buffer = buffer
  filter.type = 'lowpass'
  filter.frequency.value = 9_000
  const now = ac.currentTime
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(peak * 0.25, now + seconds * 0.2)
  gain.gain.exponentialRampToValueAtTime(peak, now + seconds * 0.5)
  gain.gain.exponentialRampToValueAtTime(peak * 0.2, now + seconds * 0.85)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)
  const direction = sleighDirection(id)
  pan.pan.setValueAtTime(-0.75 * direction, now)
  pan.pan.linearRampToValueAtTime(0.75 * direction, now + seconds)
  source.connect(filter).connect(gain).connect(pan).connect(getPitchAudioTransientOutput(ac))
  source.onended = () => {
    for (const node of [source, filter, gain, pan]) {
      try { node.disconnect() } catch { /* harmless */ }
    }
  }
  source.start(now)
}

/** The stand-in: small bright bells shaken in time with a gallop. */
function madeBells(ac: AudioContext, id: number) {
  const rate = ac.sampleRate
  const seconds = SLEIGH_CROSS / 1000 + 1
  const buffer = ac.createBuffer(1, Math.floor(rate * seconds), rate)
  const data = buffer.getChannelData(0)
  const hits = bellHitsFor(ac)
  const random = seeded(id * 11 + 5)
  // A gallop: a shake of the harness every stride, a few bells in each.
  const stride = 0.42
  for (let shake = 0.1; shake < seconds - 0.5; shake += stride * (0.9 + random() * 0.2)) {
    const count = 3 + Math.floor(random() * 4)
    for (let n = 0; n < count; n += 1) {
      const start = Math.floor((shake + n * 0.022 + random() * 0.03) * rate)
      const hit = hits[Math.floor(random() * hits.length)]
      const level = 0.35 + random() * 0.65
      for (let i = 0; i < hit.length && start + i < data.length; i += 1) data[start + i] += hit[i] * level
    }
  }
  return buffer
}

// --- Fireworks --------------------------------------------------------------

type Shell = {
  /** When it bursts, ms into the show. */
  burstAt: number
  rise: number
  /** Share of the width; the burst's height above the ridge as a share of the height. */
  x: number
  lift: number
  /** The burst's size, as a share of the height. */
  radius: number
  rgb: readonly [number, number, number]
  style: 'peony' | 'willow' | 'crackle'
  particles: number
  life: number
  seed: number
  loud: number
}

const PALETTE: readonly (readonly [number, number, number])[] = [
  [255, 214, 150], // gold
  [255, 140, 120], // rose
  [170, 235, 180], // green
  [160, 200, 255], // blue
  [240, 240, 255], // white
  [225, 165, 255], // violet
]

/** Sound reaches us this long after the flash: the town is a few hills away. */
export const FIREWORK_SOUND_DELAY = 2_400

const showCache = new Map<number, { town: number; shells: Shell[] }>()

/** One town's display: where it is, and every shell in it. */
export function fireworkShow(id: number) {
  const cached = showCache.get(id)
  if (cached) return cached
  const random = seeded(id * 13 + 1)
  const town = 0.2 + random() * 0.6
  const shells: Shell[] = []
  const add = (burstAt: number, loud: number) => {
    const style = random() < 0.2 ? 'willow' : random() < 0.3 ? 'crackle' : 'peony'
    shells.push({
      burstAt,
      rise: 1_100 + random() * 600,
      x: town + (random() - 0.5) * 0.07,
      lift: 0.035 + random() * 0.07,
      radius: (style === 'willow' ? 0.042 : 0.032) + random() * 0.02,
      rgb: style === 'willow' ? PALETTE[0] : PALETTE[Math.floor(random() * PALETTE.length)],
      style,
      particles: 70 + Math.floor(random() * 40),
      life: style === 'willow' ? 3_000 + random() * 600 : 1_800 + random() * 800,
      seed: Math.floor(random() * 1e6),
      loud,
    })
  }
  // A slow start, a steady middle, a finale.
  let at = 4_000
  while (at < 60_000) {
    add(at, 0.75 + random() * 0.25)
    at += 1_400 + random() * (at < 20_000 ? 3_200 : 2_200)
  }
  for (let finale = 62_000; finale < 72_000; finale += 280 + random() * 520) add(finale, 0.6 + random() * 0.3)
  const show = { town, shells: shells.sort((a, b) => a.burstAt - b.burstAt) }
  if (showCache.size > 32) showCache.clear()
  showCache.set(id, show)
  return show
}

const DRAG = 2.4 // per second

function clipToSky(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const step = Math.max(6, Math.round(width / 220))
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(width, 0)
  for (let x = width; x >= 0; x -= step) ctx.lineTo(x, skylineY(x, width, height))
  ctx.lineTo(0, skylineY(0, width, height))
  ctx.closePath()
  ctx.clip()
}

export function drawFireworks(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  if (elapsed < 0 || elapsed > FIREWORKS_MS) return
  const { shells } = fireworkShow(id)
  const scale = height / 1080
  const dot = Math.max(1, 1.5 * scale)
  let flash = 0

  ctx.save()
  clipToSky(ctx, width, height)
  ctx.globalCompositeOperation = 'lighter'

  for (const shell of shells) {
    const launchAt = shell.burstAt - shell.rise
    if (elapsed < launchAt || elapsed > shell.burstAt + shell.life) continue
    const x = shell.x * width
    const ground = distantRidgeY(x, width, height, 'far')
    const burstY = ground - shell.lift * height
    const [r, g, b] = shell.rgb

    if (elapsed < shell.burstAt) {
      // The rising spark, slowing as it climbs.
      const p = (elapsed - launchAt) / shell.rise
      const climb = 1 - (1 - p) * (1 - p)
      const y = ground + (burstY - ground) * climb
      ctx.fillStyle = `rgba(255,220,170,${0.45 * (1 - p * 0.4)})`
      ctx.fillRect(x - dot * 0.5, y - dot * 0.5, dot, dot)
      ctx.fillStyle = 'rgba(255,200,150,0.12)'
      ctx.fillRect(x - dot * 0.3, y, dot * 0.6, (ground - burstY) * 0.12 * (1 - p))
      continue
    }

    const age = (elapsed - shell.burstAt) / 1000
    const life = shell.life / 1000
    const fade = Math.pow(clamp01(1 - age / life), shell.style === 'willow' ? 1.1 : 1.6)
    flash = Math.max(flash, clamp01(1 - age / 0.35) * shell.loud)

    if (age < 0.5) {
      const radius = shell.radius * height * 2.2
      const bloom = ctx.createRadialGradient(x, burstY, 0, x, burstY, radius)
      const level = 0.3 * (1 - age / 0.5) ** 1.5
      bloom.addColorStop(0, `rgba(${r},${g},${b},${level})`)
      bloom.addColorStop(1, `rgba(${r},${g},${b},0)`)
      ctx.fillStyle = bloom
      ctx.fillRect(x - radius, burstY - radius, radius * 2, radius * 2)
    }

    // Each star flies out, slowed by the air, and sags: an exact path, so
    // any frame can be drawn on its own.
    const R = shell.radius * height
    const gravity = (shell.style === 'willow' ? 0.05 : 0.03) * height
    const spread = (t: number) => (1 - Math.exp(-DRAG * t))
    const sag = (t: number) => gravity * (t / DRAG - (1 - Math.exp(-DRAG * t)) / (DRAG * DRAG))
    const tail = shell.style === 'willow' ? 0.6 : 0.22
    const before = Math.max(0, age - tail)
    // Fresh stars burn hot and big, then settle to their colour.
    const hot = clamp01(1 - age / 0.45)
    const size = dot * (1 + hot * 0.8)
    const [hr, hg, hb] = [Math.min(255, r + 40 + hot * 60), Math.min(255, g + 40 + hot * 60), Math.min(255, b + 40 + hot * 60)]
    for (let i = 0; i < shell.particles; i += 1) {
      // Stars leave in every direction of a sphere; seen from afar, a filled
      // ball, a little denser at its edge.
      const z = hashFrac(shell.seed + i * 3.7) * 2 - 1
      const angle = hashFrac(shell.seed + i * 1.3) * Math.PI * 2
      const reach = R * Math.sqrt(1 - z * z) * (0.9 + hashFrac(shell.seed + i * 7.1) * 0.2)
      const cx = Math.cos(angle) * reach
      const cy = Math.sin(angle) * reach
      const px = x + cx * spread(age)
      const py = burstY + cy * spread(age) + sag(age)
      let alpha = fade * (0.75 + hashFrac(shell.seed + i * 9.9) * 0.25)
      if (shell.style === 'crackle' && age > life * 0.55) alpha *= hashFrac(shell.seed + i + Math.floor(age * 22)) > 0.5 ? 1.25 : 0.15
      ctx.strokeStyle = `rgba(${r},${g},${b},${0.42 * alpha})`
      ctx.lineWidth = dot * 0.8
      ctx.beginPath()
      ctx.moveTo(x + cx * spread(before), burstY + cy * spread(before) + sag(before))
      ctx.lineTo(px, py)
      ctx.stroke()
      ctx.fillStyle = `rgba(${hr},${hg},${hb},${Math.min(1, alpha)})`
      ctx.fillRect(px - size / 2, py - size / 2, size, size)
    }
  }
  ctx.restore()

  // A bright burst lights the hills, just a little.
  holdLandLight('fireworks', flash * 0.14)
}

// A distant firework: a soft thump with a long, low tail, and for some a
// crackle after. Made once per audio context, varied by playback rate.

const fireworkBuffers = new WeakMap<BaseAudioContext, { thump: AudioBuffer; crackle: AudioBuffer }>()

function fireworkBuffersFor(ac: BaseAudioContext) {
  const cached = fireworkBuffers.get(ac)
  if (cached) return cached
  const rate = ac.sampleRate
  const random = seeded(99)
  const thump = ac.createBuffer(1, Math.floor(rate * 2.2), rate)
  const t0 = thump.getChannelData(0)
  let low = 0
  let lower = 0
  for (let i = 0; i < t0.length; i += 1) {
    const t = i / rate
    const white = random() * 2 - 1
    low = low * 0.96 + white * 0.04
    lower = lower * 0.995 + white * 0.005
    const body = Math.exp(-t / 0.09) * low * 2.2
    const rumble = Math.exp(-t / 0.7) * lower * 5
    t0[i] = (body + rumble) * Math.min(1, t / 0.004)
  }
  const crackle = ac.createBuffer(1, Math.floor(rate * 1.6), rate)
  const c0 = crackle.getChannelData(0)
  for (let pop = 0; pop < 70; pop += 1) {
    const start = Math.floor(random() * random() * (c0.length - 400))
    const level = 0.2 + random() * 0.6
    for (let i = 0; i < 300; i += 1) c0[start + i] += (random() * 2 - 1) * level * Math.exp(-i / 50)
  }
  const made = { thump, crackle }
  fireworkBuffers.set(ac, made)
  return made
}

/** The sound of one shell, arriving now. */
export function playFireworkSound(soundOn: boolean, id: number, shellIndex: number) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (!ac) return
  const { town, shells } = fireworkShow(id)
  const shell = shells[shellIndex]
  if (!shell) return
  const { thump, crackle } = fireworkBuffersFor(ac)
  const now = ac.currentTime
  const pan = ac.createStereoPanner()
  pan.pan.value = (town - 0.5) * 1.2
  pan.connect(getPitchAudioTransientOutput(ac))
  const play = (buffer: AudioBuffer, at: number, level: number, cutoff: number, rate: number) => {
    const source = ac.createBufferSource()
    const filter = ac.createBiquadFilter()
    const gain = ac.createGain()
    source.buffer = buffer
    source.playbackRate.value = rate
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    gain.gain.value = level
    source.connect(filter).connect(gain).connect(pan)
    source.onended = () => {
      for (const node of [source, filter, gain]) {
        try { node.disconnect() } catch { /* harmless */ }
      }
    }
    source.start(now + at)
  }
  const variety = 0.82 + hashFrac(shell.seed) * 0.36
  play(thump, 0, 0.11 * shell.loud, 420, variety)
  if (shell.style === 'crackle') play(crackle, shell.life * 0.00055, 0.025 * shell.loud, 2_400, 1)
  if (shell.style === 'willow') play(crackle, 0.4, 0.012 * shell.loud, 1_400, 0.7)
  // Let the pan node go once everything through it is done.
  const stopAt = Math.max(2.4, shell.life / 1000 + 1.8)
  const silent = ac.createConstantSource()
  silent.onended = () => {
    try { pan.disconnect() } catch { /* harmless */ }
    try { silent.disconnect() } catch { /* harmless */ }
  }
  silent.start(now)
  silent.stop(now + stopAt)
}

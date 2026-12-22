import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import { useEffect, useRef } from 'react'
import { loadPitchAudioAsset, OWL_CALL_FILE, UFO_SOUND_FILE } from '../audio/audioAssets'
import { getPitchAudio, getPitchAudioTransientGeneration, getPitchAudioTransientOutput } from '../audio/pitchAudio'
import { surfaceYAt, worldBaseY } from '../world/worldState'
import { publishAmbientOwlHoot } from '../world/ambientLifeSignal'
import { worldClock } from '../world/worldClock'
import { reflectMeteor, type MeteorOnWater } from '../world/meteorReflection'
import { drawOwlEyes, owlBlinkOpen, owlEyeLift, type OwlEyes } from './owlEyes'
import { drawOwlUfo, OWL_UFO_MS } from './owlUfo'
import { onOwlStartle, owlReacts } from './owlMind'
import { drawFireworks, drawSleigh, fireworkShow, FIREWORK_SOUND_DELAY, FIREWORKS_MS, playFireworkSound, playSleighBells, primeSleighBells, SLEIGH_MS } from './seasonal'

import { holdLandLight } from '../world/landLight'
import { owlWearsHat } from '../world/christmas'
import { lakeTopY, owlPerch, shoreCoverY, shoreTrackY } from '../world/distantLandscape'

export type RareEventKind = 'aurora' | 'great-meteor' | 'supernova' | 'distant-storm' | 'ground-fog' | 'impossible-star' | 'owl' | 'owl-army' | 'owl-ufo' | 'sleigh' | 'fireworks' | 'snow-fox'

export type RareEventState = {
  kind: RareEventKind
  id: number
  /** Set on a replay from the morning card: same id (so it looks the same), fresh start. */
  replay?: number
}

type LayerProps = {
  event: RareEventState | null
  soundOn?: boolean
  onComplete?: (kind: RareEventKind, id: number) => void
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

function smoothStep(value: number) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

function seededFrac(seed: number) {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function hash2D(ix: number, iy: number, seed: number) {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123
  return n - Math.floor(n)
}

function valueNoise2D(x: number, y: number, seed: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx0 = x - ix
  const fy0 = y - iy
  const fx = fx0 * fx0 * (3 - 2 * fx0)
  const fy = fy0 * fy0 * (3 - 2 * fy0)
  const v00 = hash2D(ix, iy, seed)
  const v10 = hash2D(ix + 1, iy, seed)
  const v01 = hash2D(ix, iy + 1, seed)
  const v11 = hash2D(ix + 1, iy + 1, seed)
  const a = v00 + (v10 - v00) * fx
  const b = v01 + (v11 - v01) * fx
  return a + (b - a) * fy
}

function fbm1D(x: number, seed: number) {
  let value = 0
  let amplitude = 0.58
  let frequency = 1
  let normalizer = 0
  for (let octave = 0; octave < 4; octave++) {
    value += (valueNoise2D(x * frequency, seed + octave * 0.41, seed + octave * 17.3) * 2 - 1) * amplitude
    normalizer += amplitude
    amplitude *= 0.52
    frequency *= 2.03
  }
  return value / normalizer
}

function fbm2D(x: number, y: number, seed: number) {
  let value = 0
  let amplitude = 0.58
  let frequency = 1
  let normalizer = 0
  for (let octave = 0; octave < 4; octave++) {
    value += (valueNoise2D(x * frequency, y * frequency, seed + octave * 19.3) * 2 - 1) * amplitude
    normalizer += amplitude
    amplitude *= 0.52
    frequency *= 2.03
  }
  return value / normalizer
}

function distantRidgeY(x: number, width: number, height: number, layer: 'far' | 'near') {
  const nx = x / Math.max(1, width)
  if (layer === 'far') {
    return height * (0.686 + fbm1D(nx * 1.45 + 2.8, 183.4) * 0.020 + fbm1D(nx * 3.7 + 8.2, 271.7) * 0.006)
  }
  return height * (0.758 + fbm1D(nx * 1.92 + 5.4, 337.2) * 0.028 + fbm1D(nx * 4.9 + 1.1, 419.6) * 0.008)
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, baseY: number, height: number, alpha: number, lean: number) {
  const half = height * 0.20
  const top = x + lean * height * 0.08
  ctx.beginPath()
  ctx.moveTo(top, baseY - height)
  ctx.lineTo(x - half * 0.30, baseY - height * 0.72)
  ctx.lineTo(x - half * 0.62, baseY - height * 0.49)
  ctx.lineTo(x - half * 0.22, baseY - height * 0.52)
  ctx.lineTo(x - half, baseY - height * 0.18)
  ctx.lineTo(x - half * 0.10, baseY)
  ctx.lineTo(x + half * 0.10, baseY)
  ctx.lineTo(x + half, baseY - height * 0.18)
  ctx.lineTo(x + half * 0.24, baseY - height * 0.52)
  ctx.lineTo(x + half * 0.64, baseY - height * 0.48)
  ctx.lineTo(x + half * 0.32, baseY - height * 0.73)
  ctx.closePath()
  ctx.fillStyle = `rgba(0,1,2,${alpha})`
  ctx.fill()
}

function drawDistantLandscape(ctx: CanvasRenderingContext2D, width: number, height: number, power: number) {
  const reveal = smoothStep(clamp01(power))
  if (reveal < 0.002) return
  const floor = Math.max(height * 0.79, worldBaseY(height) - 7)
  const glow = ctx.createLinearGradient(0, height * 0.50, 0, worldBaseY(height))
  glow.addColorStop(0, 'rgba(160,176,188,0)')
  glow.addColorStop(0.56, `rgba(164,181,193,${0.075 * reveal})`)
  glow.addColorStop(1, `rgba(132,148,160,${0.018 * reveal})`)
  ctx.fillStyle = glow
  ctx.fillRect(0, height * 0.48, width, worldBaseY(height) - height * 0.48)

  const ridge = (layer: 'far' | 'near', fill: string, step: number) => {
    ctx.beginPath()
    ctx.moveTo(0, floor)
    for (let x = 0; x <= width + step; x += step) {
      const px = Math.min(width, x)
      ctx.lineTo(px, distantRidgeY(px, width, height, layer))
    }
    ctx.lineTo(width, floor)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
  }

  ridge('far', `rgba(18,23,27,${0.28 * reveal})`, Math.max(12, width / 66))
  ridge('near', `rgba(1,2,3,${0.82 * reveal})`, Math.max(8, width / 90))

  // Same philosophy as the approved depth pass: sparse irregular silhouettes,
  // plenty of empty sky, deterministic placement.
  const clusters = Math.max(3, Math.min(6, Math.round(width / 240)))
  for (let c = 0; c < clusters; c++) {
    const start = width * (0.06 + seededFrac(701 + c * 19.3) * 0.78)
    const span = width * (0.06 + seededFrac(753 + c * 13.7) * 0.12)
    const count = 2 + Math.floor(seededFrac(811 + c * 17.2) * 4)
    for (let i = 0; i < count; i++) {
      const x = Math.max(width * 0.03, Math.min(width * 0.97, start + span * (i / Math.max(1, count - 1)) + (seededFrac(901 + c * 31 + i * 12.7) - 0.5) * span * 0.22))
      const y = distantRidgeY(x, width, height, 'near')
      const treeHeight = (height < 520 ? 8 : 11) + seededFrac(955 + c * 21 + i * 14.4) * (height < 520 ? 12 : 18)
      drawTree(ctx, x, y, treeHeight, 0.92 * reveal, (seededFrac(1007 + c * 27 + i * 17) - 0.5) * 0.55)
    }
  }
}

type AuroraFieldRuntime = {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  image: ImageData
  width: number
  height: number
  lastUpdate: number
}

function createAuroraField(viewWidth: number, viewHeight: number): AuroraFieldRuntime {
  const width = Math.max(112, Math.min(224, Math.round(viewWidth / 7)))
  const skyHeight = Math.max(1, viewHeight * 0.80)
  const height = Math.max(64, Math.min(132, Math.round(width * skyHeight / Math.max(1, viewWidth))))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const fieldCtx = canvas.getContext('2d', { alpha: true })
  if (!fieldCtx) throw new Error('Unable to create aurora field canvas')
  return {
    canvas,
    ctx: fieldCtx,
    image: fieldCtx.createImageData(width, height),
    width,
    height,
    lastUpdate: -Infinity,
  }
}

function renderAuroraField(field: AuroraFieldRuntime, elapsed: number) {
  // Intentionally update this soft light field well below display refresh. The
  // browser's bilinear upscale provides the final diffusion without a blur pass.
  if (elapsed - field.lastUpdate < 68) return
  field.lastUpdate = elapsed

  const t = elapsed * 0.0000105
  const data = field.image.data
  const w = field.width
  const h = field.height

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1)
    const topEnvelope = smoothStep((ny - 0.015) / 0.085)
    const altitudeFade = 1 - smoothStep((ny - 0.78) / 0.20)
    const upperColour = 1 - smoothStep((ny - 0.34) / 0.34)

    for (let x = 0; x < w; x++) {
      const nx = x / Math.max(1, w - 1)

      // Multiple very slow domain warps make the same folds lean, gather and
      // dissolve together. Nothing here defines an individual ribbon/path.
      const broadWarp = (valueNoise2D(nx * 1.55 + t * 0.31, ny * 0.82 - t * 0.08, 72.4) - 0.5) * 1.85
      const fineWarp = (valueNoise2D(nx * 3.7 - t * 0.18, ny * 1.6 + t * 0.11, 118.7) - 0.5) * 0.72
      const foldedX = nx * 9.1 + broadWarp + fineWarp
      const foldNoise = valueNoise2D(foldedX, ny * 0.72 + t * 0.25, 201.8)
      const foldNoise2 = valueNoise2D(foldedX * 0.54 + 4.8, ny * 1.12 - t * 0.17, 267.1)
      const ridge = Math.pow(clamp01(1 - Math.abs(foldNoise * 2 - 1) * 1.62), 1.72)
      const secondaryRidge = Math.pow(clamp01(1 - Math.abs(foldNoise2 * 2 - 1) * 1.78), 2.25)

      const presence = smoothStep((valueNoise2D(nx * 1.38 + t * 0.12, ny * 0.42, 331.6) - 0.27) / 0.54)
      const breath = 0.70 + valueNoise2D(nx * 2.1 - t * 0.10, ny * 0.68 + t * 0.07, 390.3) * 0.42
      const reach = 0.50 + valueNoise2D(nx * 1.72 + t * 0.08, 0.31 + t * 0.03, 443.9) * 0.34
      const lowerEnvelope = 1 - smoothStep((ny - reach) / 0.16)
      const body = clamp01((ridge * 0.76 + secondaryRidge * 0.31) * presence * breath)
      // Soften the screen edges so no curtain is cut off hard against them.
      const sides = smoothStep(nx / 0.07) * smoothStep((1 - nx) / 0.07)
      const alpha = Math.pow(body, 1.18) * topEnvelope * lowerEnvelope * altitudeFade * (0.35 + sides * 0.65)

      // Magenta/violet exists only as a restrained high-altitude variation
      // inside the same field, never as a separate coloured ribbon.
      const violetNoise = smoothStep((valueNoise2D(nx * 2.32 + t * 0.06, ny * 0.75 - t * 0.05, 517.2) - 0.58) / 0.25)
      const violet = violetNoise * upperColour * (0.18 + secondaryRidge * 0.48)
      const greenLift = 0.62 + ridge * 0.38

      const i = (y * w + x) * 4
      data[i] = Math.round(92 + violet * 94 + greenLift * 10)
      data[i + 1] = Math.round(178 - violet * 52 + greenLift * 48)
      data[i + 2] = Math.round(132 + violet * 96 + secondaryRidge * 18)
      data[i + 3] = Math.round(clamp01(alpha) * 92)
    }
  }

  field.ctx.putImageData(field.image, 0, 0)
}

function drawAurora(
  ctx: CanvasRenderingContext2D,
  field: AuroraFieldRuntime,
  width: number,
  height: number,
  elapsed: number,
) {
  const fadeIn = smoothStep(elapsed / 18_000)
  const sustainOut = 1 - smoothStep((elapsed - 78_000) / 16_000)
  const strength = clamp01(fadeIn * sustainOut)
  if (strength <= 0) return

  renderAuroraField(field, elapsed)
  // The curtains light the snow and the lake below them.
  holdLandLight('aurora', 0.46 * strength)

  const skyBottom = height * 0.82
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  ctx.globalAlpha = strength
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(field.canvas, 0, 0, width, skyBottom)

  // One extremely broad atmospheric veil helps the pixel field belong to the
  // sky. It has no readable geometry and never defines the curtain structure.
  const veil = ctx.createRadialGradient(width * 0.50, height * 0.43, 0, width * 0.50, height * 0.43, width * 0.67)
  veil.addColorStop(0, `rgba(116, 208, 139, ${0.026 * strength})`)
  veil.addColorStop(0.48, `rgba(147, 188, 153, ${0.010 * strength})`)
  veil.addColorStop(1, 'rgba(116, 208, 139, 0)')
  ctx.fillStyle = veil
  ctx.fillRect(0, height * 0.03, width, height * 0.76)
  ctx.restore()
}

type MeteorPoint = {
  x: number
  y: number
}

type MeteorVector = {
  x: number
  y: number
}

const GREAT_METEOR_FLIGHT_MS = 4_700
const GREAT_METEOR_TRAIL_MS = 4_850

function meteorTerrainYAt(x: number, width: number, height: number) {
  const surface = surfaceYAt(x, width, height)
  return Number.isFinite(surface) ? surface : worldBaseY(height)
}

function clipMeteorToSky(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const step = Math.max(6, Math.round(width / 220))
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(width, 0)
  for (let x = width; x >= 0; x -= step) {
    ctx.lineTo(x, meteorTerrainYAt(x, width, height))
  }
  ctx.lineTo(0, meteorTerrainYAt(0, width, height))
  ctx.closePath()
  ctx.clip()
}

function meteorPointAt(width: number, height: number, flightTime: number): MeteorPoint {
  const burialDepth = Math.max(44, height * 0.058)
  const horizon = worldBaseY(height) + burialDepth
  const p = flightTime / GREAT_METEOR_FLIGHT_MS
  const sx = -width * 0.15
  const sy = height * 0.12
  const ex = width * 0.84
  const ey = horizon
  const acceleration = height * 0.082

  // Forward momentum stays constant while gravity pulls the bolide decisively
  // down through the live horizon. The endpoint is intentionally well behind
  // the world so there is no possible visible skim or stop above the terrain.
  return {
    x: sx + (ex - sx) * p,
    y: sy + (ey - sy - acceleration) * p + acceleration * p * p,
  }
}

function meteorVelocityAt(width: number, height: number, flightTime: number): MeteorVector {
  const burialDepth = Math.max(44, height * 0.058)
  const horizon = worldBaseY(height) + burialDepth
  const p = flightTime / GREAT_METEOR_FLIGHT_MS
  const sx = -width * 0.15
  const sy = height * 0.12
  const ex = width * 0.84
  const ey = horizon
  const acceleration = height * 0.082
  const dxdp = ex - sx
  const dydp = ey - sy - acceleration + 2 * acceleration * p
  return {
    x: dxdp / GREAT_METEOR_FLIGHT_MS,
    y: dydp / GREAT_METEOR_FLIGHT_MS,
  }
}

function meteorOffsetAt(sampleTime: number, age: number, height: number) {
  const ageSeconds = age / 1000
  const spread = Math.pow(clamp01(age / GREAT_METEOR_TRAIL_MS), 0.88)
  const swirl = Math.sin(sampleTime * 0.0021 + 1.8) * 0.46 + Math.sin(sampleTime * 0.0068 + 0.7) * 0.15
  const lift = 0.22 + Math.sin(sampleTime * 0.0013 + 0.35) * 0.06 + Math.sin(sampleTime * 0.0049) * 0.02
  return {
    x: swirl * Math.pow(ageSeconds, 1.12) * 0.60,
    y: -Math.pow(ageSeconds, 1.14) * lift * 0.66 - spread * height * 0.00072,
  }
}

function meteorRenderedPointAt(width: number, height: number, sampleTime: number, age: number): MeteorPoint {
  const point = meteorPointAt(width, height, sampleTime)
  const offset = meteorOffsetAt(sampleTime, age, height)
  return {
    x: point.x + offset.x,
    y: point.y + offset.y,
  }
}

const GREAT_METEOR_START_MS = 1_250
const GREAT_METEOR_RGB = [255, 236, 204] as const

/**
 * Where the great meteor is on screen, for the lake to mirror: the head while
 * it flies, then the brightest part of the body as the trail fades.
 */
function greatMeteorOnWater(width: number, height: number, elapsed: number): MeteorOnWater | null {
  const t = elapsed - GREAT_METEOR_START_MS
  if (t < 0 || t > GREAT_METEOR_FLIGHT_MS + 1_600) return null
  const headTime = Math.min(t, GREAT_METEOR_FLIGHT_MS)
  const head = meteorRenderedPointAt(width, height, headTime, t - headTime)
  const tailTime = Math.max(0, headTime - 900)
  const tail = meteorRenderedPointAt(width, height, tailTime, t - tailTime)
  const fadeIn = clamp01(t / 260)
  const afterglow = t <= GREAT_METEOR_FLIGHT_MS ? 1 : 1 - clamp01((t - GREAT_METEOR_FLIGHT_MS) / 1_600)
  return { x: head.x, y: head.y, tailX: tail.x, tailY: tail.y, alpha: fadeIn * afterglow, rgb: GREAT_METEOR_RGB }
}

function drawGreatMeteor(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number) {
  const start = 1_250
  const flightDuration = GREAT_METEOR_FLIGHT_MS
  const trailLife = GREAT_METEOR_TRAIL_MS
  const t = elapsed - start
  if (t < 0 || t > flightDuration + trailLife) return

  const headVisible = t <= flightDuration
  const sampleSpacing = 20
  const youngestSample = Math.min(t, flightDuration)
  const oldestSample = Math.max(0, youngestSample - trailLife)

  ctx.save()
  // This is the important physical rule for the event: the meteor exists only
  // in the sky. Snow, standing water and permanent ground all occlude it using
  // the same live world surface the weather systems use.
  clipMeteorToSky(ctx, width, height)
  ctx.globalCompositeOperation = 'screen'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const samples: Array<{ age: number; point: MeteorPoint }> = []
  for (let sampleTime = oldestSample; sampleTime <= youngestSample + 0.01; sampleTime += sampleSpacing) {
    const age = t - sampleTime
    samples.push({
      age,
      point: meteorRenderedPointAt(width, height, sampleTime, age),
    })
  }

  const tracePath = (maxAge: number) => {
    let first = 0
    while (first < samples.length && samples[first].age > maxAge) first++
    if (samples.length - first < 2) return null

    ctx.beginPath()
    ctx.moveTo(samples[first].point.x, samples[first].point.y)
    for (let i = first + 1; i < samples.length - 1; i++) {
      const current = samples[i].point
      const next = samples[i + 1].point
      ctx.quadraticCurveTo(current.x, current.y, (current.x + next.x) * 0.5, (current.y + next.y) * 0.5)
    }
    const last = samples[samples.length - 1].point
    ctx.lineTo(last.x, last.y)
    return { start: samples[first].point, end: last }
  }

  if (samples.length >= 2) {
    // Three continuous strokes are enough: soft atmosphere, luminous body and
    // a short hot front. No stitched per-segment styling is visible anymore.
    const wakePath = tracePath(trailLife)
    if (wakePath) {
      const gradient = ctx.createLinearGradient(wakePath.start.x, wakePath.start.y, wakePath.end.x, wakePath.end.y)
      gradient.addColorStop(0, 'rgba(148,174,198,0.006)')
      gradient.addColorStop(0.50, 'rgba(174,199,220,0.032)')
      gradient.addColorStop(1, 'rgba(211,225,236,0.105)')
      ctx.strokeStyle = gradient
      ctx.lineWidth = 8.8
      ctx.stroke()
    }

    const bodyPath = tracePath(3_500)
    if (bodyPath) {
      const gradient = ctx.createLinearGradient(bodyPath.start.x, bodyPath.start.y, bodyPath.end.x, bodyPath.end.y)
      gradient.addColorStop(0, 'rgba(194,211,225,0.020)')
      gradient.addColorStop(0.48, 'rgba(221,231,238,0.18)')
      gradient.addColorStop(0.80, 'rgba(248,231,207,0.46)')
      gradient.addColorStop(1, 'rgba(255,238,207,0.76)')
      ctx.strokeStyle = gradient
      ctx.lineWidth = 3.4
      ctx.stroke()
    }

    const hotPath = headVisible ? tracePath(1_050) : null
    if (hotPath) {
      const gradient = ctx.createLinearGradient(hotPath.start.x, hotPath.start.y, hotPath.end.x, hotPath.end.y)
      gradient.addColorStop(0, 'rgba(246,223,196,0.035)')
      gradient.addColorStop(0.54, 'rgba(255,219,165,0.28)')
      gradient.addColorStop(1, 'rgba(255,246,222,0.94)')
      ctx.strokeStyle = gradient
      ctx.lineWidth = 4.6
      ctx.stroke()
    }
  }

  // Fragmentation stays subordinate to the main body: a few tiny pieces peel
  // away, enough to imply violence without turning the event into particles.
  const fragmentTimes = [2_780, 3_540, 4_020]
  for (let i = 0; i < fragmentTimes.length; i++) {
    const born = fragmentTimes[i]
    const age = t - born
    if (age < 0 || age > 1_420) continue

    const base = meteorPointAt(width, height, Math.min(born + age * 0.90, flightDuration))
    const before = meteorPointAt(width, height, Math.max(0, born - 80))
    const after = meteorPointAt(width, height, Math.min(flightDuration, born + 80))
    const dx = after.x - before.x
    const dy = after.y - before.y
    const mag = Math.max(1, Math.hypot(dx, dy))
    const nx = -dy / mag
    const ny = dx / mag
    const side = i % 2 === 0 ? 1 : -1
    const separation = (age / 1000) * (1.7 + i * 0.95) * side
    const gravity = Math.pow(age / 1000, 2) * height * (0.0020 + i * 0.00035)
    const fx = base.x + nx * separation
    const fy = base.y + ny * separation + gravity
    const fragLife = clamp01(1 - age / 1_420)

    const tailMs = Math.min(190, age)
    if (tailMs > 30) {
      const tailBase = meteorPointAt(width, height, Math.max(0, born + (age - tailMs) * 0.90))
      ctx.beginPath()
      ctx.moveTo(tailBase.x + nx * separation * 0.48, tailBase.y + ny * separation * 0.48)
      ctx.lineTo(fx, fy)
      ctx.strokeStyle = `rgba(233,224,213,${0.085 * fragLife})`
      ctx.lineWidth = 0.40 + i * 0.04
      ctx.stroke()
    }

    const halo = ctx.createRadialGradient(fx, fy, 0, fx, fy, 3.3 + i * 0.22)
    halo.addColorStop(0, `rgba(255,229,199,${0.085 * fragLife})`)
    halo.addColorStop(1, 'rgba(188,220,242,0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(fx, fy, 3.3 + i * 0.22, 0, Math.PI * 2)
    ctx.fill()

    ctx.beginPath()
    ctx.arc(fx, fy, 0.54 + i * 0.04, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(250,241,230,${0.40 * fragLife})`
    ctx.fill()
  }

  // The ionized train is aftermath only. It hangs where the bolide passed and
  // slowly diffuses while the head is already hidden behind the landscape.
  const trainAfter = t - flightDuration
  if (trainAfter > 0) {
    const trainFade = clamp01(1 - trainAfter / 1_900)
    if (trainFade > 0) {
      ctx.beginPath()
      let began = false
      const trainStart = Math.max(0, flightDuration - 1_850)
      for (let sampleTime = trainStart; sampleTime <= flightDuration; sampleTime += 56) {
        const age = trainAfter + (flightDuration - sampleTime)
        const point = meteorRenderedPointAt(width, height, sampleTime, age)
        const wobble = Math.sin(sampleTime * 0.0055 + trainAfter * 0.004) * (1.0 + trainAfter / 500)
        if (!began) {
          ctx.moveTo(point.x + wobble * 0.18, point.y - wobble * 0.05)
          began = true
        } else {
          ctx.lineTo(point.x + wobble * 0.18, point.y - wobble * 0.05)
        }
      }
      ctx.strokeStyle = `rgba(197,211,224,${0.082 * trainFade})`
      ctx.lineWidth = 2.7 + (1 - trainFade) * 2.5
      ctx.stroke()
    }
  }

  if (headVisible) {
    const head = meteorRenderedPointAt(width, height, t, 0)
    const velocity = meteorVelocityAt(width, height, t)
    const mag = Math.max(0.0001, Math.hypot(velocity.x, velocity.y))
    const dirX = velocity.x / mag
    const dirY = velocity.y / mag
    const phase = clamp01(t / flightDuration)
    const burn = 0.80 + Math.sin(Math.min(1, phase * 1.12) * Math.PI) * 0.20

    // A very broad, barely-there bloom gives the fireball atmospheric scale.
    const atmosphereGlow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 74)
    atmosphereGlow.addColorStop(0, `rgba(255,208,151,${0.044 * burn})`)
    atmosphereGlow.addColorStop(0.34, `rgba(235,195,158,${0.020 * burn})`)
    atmosphereGlow.addColorStop(1, 'rgba(196,214,230,0)')
    ctx.fillStyle = atmosphereGlow
    ctx.beginPath()
    ctx.arc(head.x, head.y, 74, 0, Math.PI * 2)
    ctx.fill()

    // The head is deliberately substantial: a short incandescent shoulder
    // joins the trail into a compact fireball rather than a dot-on-a-line.
    ctx.beginPath()
    ctx.moveTo(head.x - dirX * 34, head.y - dirY * 34)
    ctx.lineTo(head.x, head.y)
    ctx.strokeStyle = `rgba(255,218,163,${0.34 * burn})`
    ctx.lineWidth = 5.2
    ctx.stroke()

    const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 27)
    glow.addColorStop(0, `rgba(255,254,244,${0.90 * burn})`)
    glow.addColorStop(0.12, `rgba(255,239,207,${0.72 * burn})`)
    glow.addColorStop(0.30, `rgba(255,211,151,${0.42 * burn})`)
    glow.addColorStop(0.58, `rgba(241,185,129,${0.16 * burn})`)
    glow.addColorStop(0.82, `rgba(194,218,237,${0.055 * burn})`)
    glow.addColorStop(1, 'rgba(159,211,247,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(head.x, head.y, 27, 0, Math.PI * 2)
    ctx.fill()

    ctx.beginPath()
    ctx.arc(head.x, head.y, 5.1 + burn * 0.9, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,238,208,0.98)'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(head.x, head.y, 2.3 + burn * 0.35, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,255,251,0.99)'
    ctx.fill()
  }

  // A tiny glow sits just above the place where the bolide disappears. Because
  // the entire event is sky-clipped, this cannot paint over the foreground.
  const horizonMoment = flightDuration - 370
  const horizonFlash = clamp01(1 - Math.abs(t - horizonMoment) / 420)
  if (horizonFlash > 0) {
    const impact = meteorPointAt(width, height, horizonMoment)
    const terrainY = meteorTerrainYAt(impact.x, width, height)
    const glow = ctx.createRadialGradient(impact.x, terrainY - 2, 0, impact.x, terrainY - 2, width * 0.082)
    glow.addColorStop(0, `rgba(241,207,169,${0.048 * horizonFlash})`)
    glow.addColorStop(0.38, `rgba(163,181,199,${0.014 * horizonFlash})`)
    glow.addColorStop(1, 'rgba(132,154,176,0)')
    ctx.fillStyle = glow
    ctx.fillRect(impact.x - width * 0.082, terrainY - height * 0.055, width * 0.164, height * 0.07)
  }

  // Peak burn still lifts the world by only a few percent: enough for scale,
  // never enough to turn the rare event into a flash effect.
  const flash = Math.max(0, 1 - Math.abs(t - 3_420) / 980)
  if (flash > 0) {
    const gradient = ctx.createLinearGradient(0, height * 0.54, 0, height)
    gradient.addColorStop(0, 'rgba(176,188,197,0)')
    gradient.addColorStop(1, `rgba(183,190,194,${0.027 * flash})`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, height * 0.52, width, height * 0.48)
  }

  ctx.restore()
}

function drawImpossibleStar(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number) {
  const total = 32_000
  if (elapsed < 0 || elapsed > total) return
  const startX = width * 0.73
  const startY = height * 0.18
  let x = startX
  let y = startY
  let alpha = 0.62
  let trail = 0

  if (elapsed < 11_000) {
    const p = elapsed / 11_000
    x += width * 0.105 * p
    y += height * 0.038 * p
  } else if (elapsed < 18_000) {
    x += width * 0.105
    y += height * 0.038
    alpha *= 0.92 + Math.sin(elapsed * 0.003) * 0.08
  } else if (elapsed < 27_000) {
    const p = (elapsed - 18_000) / 9_000
    x += width * (0.105 - 0.072 * p)
    y += height * (0.038 - 0.085 * p)
  } else {
    const p = smoothStep((elapsed - 27_000) / 5_000)
    x += width * (0.033 - 0.48 * p)
    y += height * (-0.047 - 0.32 * p)
    alpha *= 1 - p * 0.82
    trail = p
  }

  if (trail > 0.01) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + width * 0.045 * trail, y + height * 0.035 * trail)
    ctx.strokeStyle = `rgba(215,226,232,${0.12 * trail})`
    ctx.lineWidth = 0.7
    ctx.stroke()
  }

  ctx.beginPath()
  ctx.arc(x, y, 1.05, 0, Math.PI * 2)
  ctx.fillStyle = `rgba(229,235,238,${alpha})`
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x, y, 3.2, 0, Math.PI * 2)
  ctx.fillStyle = `rgba(196,211,220,${alpha * 0.07})`
  ctx.fill()
}

function drawSupernova(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  const duration = 9_000
  if (elapsed < 0 || elapsed > duration) return

  // Preserve the original v1.62.0 supernova timing and geometry. The only
  // additions are a restrained red-giant prelude, subtle warmth in the bloom,
  // and a softer shockwave so the detonation still reads as an explosion.
  const x = width * (0.20 + seededFrac(id * 19.7 + 4.1) * 0.60)
  const y = height * (0.10 + seededFrac(id * 31.3 + 7.8) * 0.30)
  const intro = smoothStep(elapsed / 650)
  const redden = smoothStep((elapsed - 850) / 760)
  const ignition = smoothStep((elapsed - 1_850) / 720)
  const collapse = smoothStep((elapsed - 5_250) / 1_950)
  const vanish = smoothStep((elapsed - 7_150) / 1_450)
  const presence = clamp01(intro * (1 - vanish))
  if (presence <= 0.001) return

  const bloom = ignition * (1 - collapse)
  // The detonation is bright enough to show the land for a few seconds.
  holdLandLight('supernova', 0.5 * bloom)
  const collapsedCore = ignition * collapse * (1 - vanish)
  const baseStar = (1 - ignition) * presence
  const maxShell = Math.max(17, Math.min(31, width * 0.018))
  const shellRadius = 2.2 + maxShell * (0.72 + smoothStep((elapsed - 2_300) / 2_000) * 0.28) * bloom
  const glowRadius = Math.max(34, Math.min(72, width * 0.042)) * (0.50 + bloom * 0.50)

  ctx.save()
  ctx.globalCompositeOperation = 'screen'

  if (baseStar > 0.001) {
    // Small red-giant beat: the ordinary star warms and grows only slightly.
    const starRadius = 1.05 * (1 + redden * 0.38)
    const haloRadius = 3.6 * (1 + redden * 0.22)
    const red = Math.round(232 + redden * 20)
    const green = Math.round(238 - redden * 92)
    const blue = Math.round(241 - redden * 122)

    ctx.beginPath()
    ctx.arc(x, y, starRadius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(${red},${green},${blue},${0.68 * baseStar})`
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, y, haloRadius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(218,${Math.round(214 - redden * 80)},${Math.round(225 - redden * 108)},${0.055 * baseStar})`
    ctx.fill()
  }

  if (bloom > 0.001) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, glowRadius)
    glow.addColorStop(0, `rgba(255,249,232,${0.26 * bloom})`)
    glow.addColorStop(0.18, `rgba(248,223,181,${0.16 * bloom})`)
    glow.addColorStop(0.55, `rgba(218,169,142,${0.065 * bloom})`)
    glow.addColorStop(1, 'rgba(181,94,72,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(x, y, glowRadius, 0, Math.PI * 2)
    ctx.fill()

    // Keep the original shockwave because it gives the event its abrupt
    // explosive read, but soften it so it no longer dominates as a hard white ring.
    ctx.beginPath()
    ctx.arc(x, y, shellRadius, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(246,221,187,${0.16 * bloom})`
    ctx.lineWidth = Math.max(0.6, Math.min(1.15, width * 0.00068))
    ctx.stroke()

    const innerRadius = Math.max(3.8, Math.min(6.2, width * 0.0034)) * (0.72 + bloom * 0.28)
    ctx.beginPath()
    ctx.arc(x, y, innerRadius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(255,244,222,${0.96 * bloom})`
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, y, innerRadius * 0.43, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(255,255,250,${0.99 * bloom})`
    ctx.fill()
  }

  if (collapsedCore > 0.001) {
    // Preserve the original collapse back to a pinprick before disappearing.
    const coreRadius = 1.0 + (1 - collapse) * 4.6
    const coreAlpha = clamp01(collapsedCore * (1 - vanish * 0.55))
    const tinyGlow = ctx.createRadialGradient(x, y, 0, x, y, 13)
    tinyGlow.addColorStop(0, `rgba(247,229,205,${0.18 * coreAlpha})`)
    tinyGlow.addColorStop(1, 'rgba(214,171,150,0)')
    ctx.fillStyle = tinyGlow
    ctx.beginPath()
    ctx.arc(x, y, 13, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, y, coreRadius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(249,242,229,${0.90 * coreAlpha})`
    ctx.fill()
  }

  ctx.restore()
}

function drawOwl(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  const duration = 9_600
  if (elapsed < 0 || elapsed > duration) return

  const fadeIn = smoothStep(elapsed / 1_050)
  const fadeOut = 1 - smoothStep((elapsed - 7_350) / 1_650)
  const presence = clamp01(fadeIn * fadeOut)
  if (presence <= 0) return

  // Keep the sighting away from dead-centre so it feels discovered rather than
  // presented. The eyes sit just above the live local terrain, not at a fixed
  // screen coordinate, so snow/water aftermath still belongs to the world.
  // The owl lives on the great oak's bare branch over the water: only its
  // eyes show, sitting just above the branch.
  const perch = owlPerch(width, height)
  const centerX = perch.x
  const shift = smoothStep((elapsed - 4_550) / 700)
  const centerY = perch.y - owlEyeLift(perch.size) - shift * 0.8
  const spacing = Math.max(9.5, Math.min(15.5, width * 0.0105))
  const eyeRadiusX = Math.max(1.8, Math.min(2.8, width * 0.0020))

  // Two slightly imperfect blinks. The tiny left/right offset prevents them
  // from reading like synchronized UI indicators.
  const firstLeft = owlBlinkOpen(elapsed, 2_920, 175)
  const firstRight = owlBlinkOpen(elapsed, 2_965, 168)
  const secondLeft = owlBlinkOpen(elapsed, 4_410, 190)
  const secondRight = owlBlinkOpen(elapsed, 4_355, 184)
  const leftOpen = Math.max(0.025, firstLeft * secondLeft)
  const rightOpen = Math.max(0.025, firstRight * secondRight)
  const breath = 0.91 + Math.sin(elapsed * 0.0021 + id * 0.37) * 0.09
  const alpha = presence * breath

  // The owl watches whatever is happening (the train, a balloon, a meteor,
  // the walker) and startles at lightning; see owlMind.
  const eyes = owlReacts({
    key: `owl-${id}`,
    id,
    elapsed,
    width,
    height,
    eyes: { x: centerX + shift * 0.63, y: centerY, spacing, rx: eyeRadiusX, alpha, openLeft: leftOpen, openRight: rightOpen },
  })
  drawOwlEyes(ctx, eyes)
  if (owlWearsHat(id)) drawSantaHat(ctx, eyes, presence, elapsed)
}

/**
 * The owl's Santa hat, Christmas only (christmas.ts): a dim red cone set at a
 * jaunty angle on the unseen head, its white trim and bobble catching what
 * little light there is. It turns with the head, and the bobble swings a
 * little when the owl looks round.
 */
function drawSantaHat(ctx: CanvasRenderingContext2D, eyes: OwlEyes, presence: number, elapsed: number) {
  const u = eyes.spacing
  const turn = Math.max(-1, Math.min(1, eyes.turn ?? 0))
  const lookX = Math.max(-1, Math.min(1, eyes.lookX ?? 0))
  // The head is a little wider than the eyes, its crown a little above them.
  const cx = eyes.x + turn * u * 0.35
  const brimY = eyes.y - u * 0.62
  const halfBrim = u * 0.82 * (1 - Math.abs(turn) * 0.12)
  const tilt = -0.16 + turn * 0.12
  const swing = Math.sin(elapsed * 0.0024) * 0.08 + lookX * 0.12
  const alpha = presence * 0.9

  ctx.save()
  ctx.translate(cx, brimY)
  ctx.rotate(tilt)
  // The cone: up from the brim, flopping over to one side.
  const tipX = u * (0.95 + swing)
  const tipY = -u * 0.85
  ctx.fillStyle = `rgba(150, 34, 38, ${(0.5 * alpha).toFixed(3)})`
  ctx.beginPath()
  ctx.moveTo(-halfBrim * 0.92, 0)
  ctx.quadraticCurveTo(-halfBrim * 0.55, -u * 1.25, u * 0.2, -u * 1.22)
  ctx.quadraticCurveTo(tipX * 0.8, -u * 1.2, tipX, tipY)
  ctx.quadraticCurveTo(u * 0.45, -u * 0.86, halfBrim * 0.92, 0)
  ctx.closePath()
  ctx.fill()
  // A faint sheen where the moon catches the fold.
  ctx.strokeStyle = `rgba(214, 92, 88, ${(0.22 * alpha).toFixed(3)})`
  ctx.lineWidth = Math.max(0.6, u * 0.07)
  ctx.beginPath()
  ctx.moveTo(-halfBrim * 0.5, -u * 0.55)
  ctx.quadraticCurveTo(-halfBrim * 0.25, -u * 1.08, u * 0.25, -u * 1.12)
  ctx.stroke()
  // The white trim.
  ctx.fillStyle = `rgba(226, 222, 214, ${(0.55 * alpha).toFixed(3)})`
  ctx.beginPath()
  ctx.roundRect(-halfBrim, -u * 0.2, halfBrim * 2, u * 0.32, u * 0.16)
  ctx.fill()
  // The bobble, with a little glow of its own.
  const bob = { x: tipX + u * 0.05, y: tipY + u * 0.1 }
  const glow = ctx.createRadialGradient(bob.x, bob.y, 0, bob.x, bob.y, u * 0.55)
  glow.addColorStop(0, `rgba(240, 236, 228, ${(0.16 * alpha).toFixed(3)})`)
  glow.addColorStop(1, 'rgba(240, 236, 228, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(bob.x, bob.y, u * 0.55, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = `rgba(232, 228, 220, ${(0.62 * alpha).toFixed(3)})`
  ctx.beginPath()
  ctx.arc(bob.x, bob.y, u * 0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}


function drawOwlArmy(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  const duration = 8_050
  if (elapsed < 0 || elapsed > duration) return

  // The real field hoot begins at 5.35s; give it a beat to register before the
  // reveal so the sequence reads as hoot -> twenty eyes -> nothing.
  const armyStart = 6_100
  const armyEnd = 7_700
  if (elapsed < armyStart) {
    drawOwl(ctx, width, height, elapsed, id)
    return
  }
  if (elapsed > armyEnd) return

  const fadeIn = smoothStep((elapsed - armyStart) / 150)
  const fadeOut = 1 - smoothStep((elapsed - (armyEnd - 180)) / 180)
  const presence = clamp01(fadeIn * fadeOut)
  if (presence <= 0.001) return

  // Ten pairs = twenty eyes total. They arrive together and hold their gaze;
  // then a blink runs down the line, outward from the owl on the oak, one
  // pair after the next. One pair misses it and blinks on its own, slowly,
  // a beat after everyone else. Then they are gone together.
  const perchX = owlPerch(width, height).x
  const order = Array.from({ length: 10 }, (_, i) => i)
  const xs: number[] = []
  const pairs: { x: number; y: number; spacing: number; rx: number; alpha: number }[] = []
  for (let i = 0; i < 10; i++) {
    const lane = i / 9
    const jitter = (seededFrac(id * 41.7 + i * 13.9 + 2.4) - 0.5) * 0.055
    const x = width * Math.max(0.065, Math.min(0.935, 0.085 + lane * 0.83 + jitter))
    // Twenty eyes looking out from the shore forest, at every depth of it.
    const cover = shoreCoverY(x, width, height)
    const ground = shoreTrackY(x, width, height)
    const depth = seededFrac(id * 53.1 + i * 17.2 + 9.6)
    const y = Math.min(ground - 3, cover + Math.max(3, (ground - cover) * (0.2 + depth * 0.55)))
    const scale = 0.66 + seededFrac(id * 29.4 + i * 7.7 + 6.1) * 0.48
    const spacing = Math.max(7.2, Math.min(13.8, width * 0.0088)) * scale
    const eyeRx = Math.max(1.45, Math.min(2.45, width * 0.00175)) * scale
    xs[i] = x
    pairs.push({ x, y, spacing, rx: eyeRx, alpha: presence * (0.72 + seededFrac(id * 71.3 + i * 5.1) * 0.22) })
  }
  order.sort((a, b) => Math.abs(xs[a] - perchX) - Math.abs(xs[b] - perchX))
  // The late pair sits mid-line, so its blink stands alone rather than
  // reading as the end of the ripple.
  const late = order[3 + Math.floor(seededFrac(id * 19.3 + 4.2) * 4)]
  const rippleAt = 6_620
  let step = 0
  for (const i of order) {
    if (i === late) {
      const lazy = owlBlinkOpen(elapsed, 7_350, 185)
      drawOwlEyes(ctx, { ...pairs[i], openLeft: lazy, openRight: lazy })
      continue
    }
    const at = rippleAt + step * 55
    step += 1
    drawOwlEyes(ctx, {
      ...pairs[i],
      openLeft: owlBlinkOpen(elapsed, at, 105),
      openRight: owlBlinkOpen(elapsed, at + 12, 105),
    })
  }
}


function drawDistantStorm(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  const duration = 72_000
  const fade = smoothStep(Math.min(elapsed / 8_000, (duration - elapsed) / 10_000))
  if (fade <= 0) return

  // Deterministic pulse schedule per trigger: no local bolt, only off-screen weather.
  const pulses = [7_000, 15_800, 26_500, 38_100, 51_000, 63_000]
  let reveal = 0
  for (let i = 0; i < pulses.length; i++) {
    const jitter = (seededFrac(id * 13.1 + i * 5.7) - 0.5) * 2_000
    const age = elapsed - (pulses[i] + jitter)
    if (age < 0 || age > 1_900) continue
    const first = Math.exp(-Math.pow((age - 120) / 105, 2))
    const second = Math.exp(-Math.pow((age - 430) / 150, 2)) * 0.54
    const echo = Math.exp(-Math.pow((age - 950) / 310, 2)) * 0.17
    reveal = Math.max(reveal, first, second, echo)
  }

  if (reveal > 0.002) {
    drawDistantLandscape(ctx, width, height, reveal * fade)
    // A soft-edged curtain of rain under the storm: a stretched glow, not a
    // box, so it has no edges of its own when the flash lights it.
    const curtainX = width * (0.53 + seededFrac(id * 7.4) * 0.14) + width * 0.075
    const curtainY = height * 0.56
    const across = width * 0.085
    const tall = height * 0.17
    ctx.save()
    ctx.translate(curtainX, curtainY)
    ctx.scale(1, tall / across)
    const rainCurtain = ctx.createRadialGradient(0, 0, 0, 0, 0, across)
    rainCurtain.addColorStop(0, `rgba(138,153,165,${0.02 * reveal})`)
    rainCurtain.addColorStop(0.6, `rgba(138,153,165,${0.009 * reveal})`)
    rainCurtain.addColorStop(1, 'rgba(138,153,165,0)')
    ctx.fillStyle = rainCurtain
    ctx.beginPath()
    ctx.arc(0, 0, across, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

function playMeteorBoom(soundOn: boolean) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (!ac) return

  const duration = 6.8
  const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * duration), ac.sampleRate)
  const data = buffer.getChannelData(0)
  let low = 0
  let sub = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / ac.sampleRate
    const white = Math.random() * 2 - 1
    low = low * 0.992 + white * 0.008
    sub = sub * 0.998 + white * 0.002
    const attack = Math.min(1, t / 0.20)
    const decay = Math.exp(-t / 3.4)
    const roll = 0.76 + Math.sin(t * 2.4) * 0.15 + Math.sin(t * 0.73 + 1.2) * 0.09
    data[i] = (low * 0.52 + sub * 0.50 + white * 0.018) * attack * decay * roll
  }

  const source = ac.createBufferSource()
  const filter = ac.createBiquadFilter()
  const gain = ac.createGain()
  source.buffer = buffer
  filter.type = 'lowpass'
  filter.frequency.value = 165
  gain.gain.value = 0.095
  source.connect(filter).connect(gain).connect(getPitchAudioTransientOutput(ac))
  source.onended = () => {
    try { source.disconnect() } catch { /* harmless */ }
    try { filter.disconnect() } catch { /* harmless */ }
    try { gain.disconnect() } catch { /* harmless */ }
  }
  source.start()
}

type SpriteSound = { offset: number; duration: number; gain: number }

/**
 * The owl's voice: six ElevenLabs sounds in one file (see AUDIO_SOURCES.md),
 * each a slice at a known offset. Levels are set in the file; gain here
 * only places each one in the night.
 */
const OWL_SOUNDS = {
  hoot: { offset: 0, duration: 5.0, gain: 0.38 },
  alarm: { offset: 5.4, duration: 0.62, gain: 0.26 },
  taken: { offset: 6.42, duration: 0.95, gain: 0.3 },
  dazed: { offset: 7.77, duration: 0.63, gain: 0.32 },
  wings: { offset: 8.8, duration: 0.68, gain: 0.2 },
  army: { offset: 9.88, duration: 2.45, gain: 0.24 },
} as const satisfies Record<string, SpriteSound>
export type OwlSound = keyof typeof OWL_SOUNDS

/** The abduction craft, the same way: a loopable hum, the beam, two zips. */
const UFO_SOUNDS = {
  hum: { offset: 0, duration: 6.0, gain: 0.16 },
  beam: { offset: 6.4, duration: 2.45, gain: 0.2 },
  away: { offset: 9.25, duration: 1.0, gain: 0.22 },
  in: { offset: 10.65, duration: 0.9, gain: 0.22 },
} as const satisfies Record<string, SpriteSound>
type UfoSound = keyof typeof UFO_SOUNDS

/**
 * Plays one slice of a sprite. With hold, the slice loops for that many
 * seconds, fading in and out over fade seconds (the hum).
 */
function playSprite(
  soundOn: boolean,
  file: string,
  sound: SpriteSound,
  isEventCurrent: () => boolean = () => true,
  hold?: { seconds: number; fadeIn: number; fadeOut: number },
) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (!ac) return
  const transientGeneration = getPitchAudioTransientGeneration()
  void loadPitchAudioAsset(ac, file)
    .then((buffer) => {
      if (ac.state !== 'running' || !isEventCurrent()) return
      if (transientGeneration !== getPitchAudioTransientGeneration()) return
      const duration = Math.min(sound.duration, buffer.duration - sound.offset)
      if (duration <= 0.1) return
      const source = ac.createBufferSource()
      const gain = ac.createGain()
      source.buffer = buffer
      const now = ac.currentTime
      const length = hold ? hold.seconds : duration
      const fadeIn = hold ? hold.fadeIn : 0.03
      const fadeOut = hold ? hold.fadeOut : 0.08
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(sound.gain, now + fadeIn)
      gain.gain.setValueAtTime(sound.gain, now + Math.max(fadeIn, length - fadeOut))
      gain.gain.exponentialRampToValueAtTime(0.0001, now + length)
      source.connect(gain).connect(getPitchAudioTransientOutput(ac))
      source.onended = () => {
        try { source.disconnect() } catch { /* harmless */ }
        try { gain.disconnect() } catch { /* harmless */ }
      }
      if (hold) {
        source.loop = true
        source.loopStart = sound.offset
        source.loopEnd = sound.offset + duration
        source.start(now, sound.offset)
        source.stop(now + length + 0.05)
      } else {
        source.start(now, sound.offset, duration)
      }
    })
    .catch(() => undefined)
}

function playOwlSound(soundOn: boolean, name: OwlSound, isEventCurrent?: () => boolean) {
  playSprite(soundOn, OWL_CALL_FILE, OWL_SOUNDS[name], isEventCurrent)
}

function playUfoSound(soundOn: boolean, name: UfoSound, isEventCurrent?: () => boolean, hold?: { seconds: number; fadeIn: number; fadeOut: number }) {
  playSprite(soundOn, UFO_SOUND_FILE, UFO_SOUNDS[name], isEventCurrent, hold)
}

export function RareSkyEventLayer({ event, soundOn = false, onComplete }: LayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const eventRef = useRef(event)
  const soundRef = useRef(soundOn)
  const completeRef = useRef(onComplete)

  useEffect(() => { eventRef.current = event }, [event])
  useEffect(() => { soundRef.current = soundOn }, [soundOn])
  useEffect(() => { completeRef.current = onComplete }, [onComplete])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    const surface = createCanvasSurface(canvas, ctx, 1.35)
    let raf = 0
    let currentId = -1
    let currentKind: RareEventKind | null = null
    let startedAt = 0
    let greatMeteorAnchor: { id: number; elapsed: number; at: number } | null = null
    let completed = false
    let lastRenderedAt = 0
    let boomTimer: number | null = null
    let owlTimer: number | null = null
    let cueTimers: number[] = []
    // A startled owl cries out (once per startle; see owlMind).
    const stopStartleCry = onOwlStartle(() => playOwlSound(soundRef.current, 'alarm'))
    const clearCues = () => {
      for (const timer of cueTimers) worldClock.clearTimeout(timer)
      cueTimers = []
    }
    let auroraField: AuroraFieldRuntime | null = null
    let disposed = false

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      surface.resize(width, height)
      auroraField = null
    }

    const durationFor = (kind: RareEventKind | null) => {
      if (kind === 'aurora') return 94_000
      if (kind === 'great-meteor') return 15_500
      if (kind === 'supernova') return 9_000
      if (kind === 'distant-storm') return 72_000
      if (kind === 'impossible-star') return 32_000
      if (kind === 'owl') return 9_600
      if (kind === 'owl-army') return 8_050
      if (kind === 'owl-ufo') return OWL_UFO_MS
      if (kind === 'sleigh') return SLEIGH_MS
      if (kind === 'fireworks') return FIREWORKS_MS
      return 0
    }

    const draw = (time: number) => {
      const requested = eventRef.current
      if (!requested || requested.kind === 'ground-fog') {
        currentId = -1
        currentKind = null
        completed = false
        if (boomTimer !== null) {
          worldClock.clearTimeout(boomTimer)
          boomTimer = null
        }
        if (owlTimer !== null) {
          worldClock.clearTimeout(owlTimer)
          owlTimer = null
        }
        clearCues()
        ctx.clearRect(0, 0, width, height)
        raf = requestSceneFrame(draw)
        return
      }

      if (requested.id !== currentId || requested.kind !== currentKind) {
        if (boomTimer !== null) worldClock.clearTimeout(boomTimer)
        if (owlTimer !== null) worldClock.clearTimeout(owlTimer)
        clearCues()
        currentId = requested.id
        currentKind = requested.kind
        startedAt = time
        completed = false
        lastRenderedAt = 0
        if (requested.kind === 'aurora' && auroraField) auroraField.lastUpdate = -Infinity
        if (requested.kind === 'great-meteor') {
          boomTimer = worldClock.setTimeout(() => {
            playMeteorBoom(soundRef.current)
            boomTimer = null
          }, 12_300)
        }
        if (requested.kind === 'sleigh') {
          const sleighId = requested.id
          const isCurrent = () => !disposed && eventRef.current?.id === sleighId && eventRef.current.kind === 'sleigh'
          primeSleighBells(soundRef.current)
          cueTimers.push(worldClock.setTimeout(() => playSleighBells(soundRef.current, sleighId, isCurrent), 1_000))
        }
        if (requested.kind === 'fireworks') {
          // Each thump arrives a couple of seconds after its flash.
          const showId = requested.id
          fireworkShow(showId).shells.forEach((shell, index) => {
            cueTimers.push(worldClock.setTimeout(() => playFireworkSound(soundRef.current, showId, index), shell.burstAt + FIREWORK_SOUND_DELAY))
          })
        }
        if (requested.kind === 'owl' || requested.kind === 'owl-army' || requested.kind === 'owl-ufo') {
          const isCurrent = () => {
            if (disposed) return false
            const current = eventRef.current
            return current?.id === requested.id && current.kind === requested.kind
          }
          if (soundRef.current) {
            const owlAudio = getPitchAudio()
            if (owlAudio) void loadPitchAudioAsset(owlAudio, OWL_CALL_FILE).catch(() => undefined)
          }
          owlTimer = worldClock.setTimeout(() => {
            publishAmbientOwlHoot()
            playOwlSound(soundRef.current, 'hoot', isCurrent)
            owlTimer = null
          }, 5_350)
          const cue = (at: number, name: OwlSound) => {
            cueTimers.push(worldClock.setTimeout(() => playOwlSound(soundRef.current, name, isCurrent), at))
          }
          // The army answers; the abducted owl is pulled up, lands back with
          // a flutter, and asks.
          if (requested.kind === 'owl-army') cue(6_000, 'army')
          if (requested.kind === 'owl-ufo') {
            if (soundRef.current) {
              const ufoAudio = getPitchAudio()
              if (ufoAudio) void loadPitchAudioAsset(ufoAudio, UFO_SOUND_FILE).catch(() => undefined)
            }
            const craft = (at: number, name: UfoSound, hold?: { seconds: number; fadeIn: number; fadeOut: number }) => {
              cueTimers.push(worldClock.setTimeout(() => playUfoSound(soundRef.current, name, isCurrent, hold), at))
            }
            // Timed to owlUfo: it arrives, beams, zips off; comes back, beams, leaves.
            craft(6_650, 'hum', { seconds: 7.2, fadeIn: 1.2, fadeOut: 1.1 })
            craft(8_850, 'beam')
            craft(12_000, 'away')
            craft(14_750, 'in')
            craft(14_900, 'hum', { seconds: 2.9, fadeIn: 0.3, fadeOut: 0.8 })
            craft(15_500, 'beam')
            craft(16_800, 'away')
            cue(11_250, 'taken')
            cue(16_250, 'wings')
            cue(16_900, 'dazed')
          }
        }
      }

      const elapsed = time - startedAt
      const minFrameMs = currentKind === 'great-meteor' ? 0 : 30
      if (minFrameMs > 0 && time - lastRenderedAt < minFrameMs) {
        raf = requestSceneFrame(draw)
        return
      }
      lastRenderedAt = time
      ctx.clearRect(0, 0, width, height)

      if (currentKind === 'aurora') {
        if (!auroraField) auroraField = createAuroraField(width, height)
        drawAurora(ctx, auroraField, width, height, elapsed)
      }
      if (currentKind === 'great-meteor') {
        drawGreatMeteor(ctx, width, height, elapsed)
        // The lake mirrors it (drawn by the land layer). Each frame re-anchors
        // where the meteor is on the world clock: a start time taken once can
        // be off by a second when the first frames land during page boot.
        const anchorNow = worldClock.now()
        if (!greatMeteorAnchor || greatMeteorAnchor.id !== currentId) {
          const anchor = { id: currentId, elapsed, at: anchorNow }
          greatMeteorAnchor = anchor
          reflectMeteor(`great-meteor-${currentId}-${eventRef.current?.replay ?? 0}`, anchorNow - elapsed + GREAT_METEOR_START_MS + GREAT_METEOR_FLIGHT_MS + 4_000, (now) => (
            greatMeteorOnWater(window.innerWidth, window.innerHeight, anchor.elapsed + (now - anchor.at))
          ))
        }
        greatMeteorAnchor.elapsed = elapsed
        greatMeteorAnchor.at = anchorNow
      }
      if (currentKind === 'supernova') drawSupernova(ctx, width, height, elapsed, currentId)
      if (currentKind === 'distant-storm') drawDistantStorm(ctx, width, height, elapsed, currentId)
      if (currentKind === 'impossible-star') drawImpossibleStar(ctx, width, height, elapsed)
      if (currentKind === 'owl') drawOwl(ctx, width, height, elapsed, currentId)
      if (currentKind === 'owl-army') drawOwlArmy(ctx, width, height, elapsed, currentId)
      if (currentKind === 'owl-ufo') drawOwlUfo(ctx, width, height, elapsed, currentId)
      if (currentKind === 'sleigh') drawSleigh(ctx, width, height, elapsed, currentId)
      if (currentKind === 'fireworks') drawFireworks(ctx, width, height, elapsed, currentId)

      const duration = durationFor(currentKind)
      if (!completed && duration > 0 && elapsed >= duration) {
        completed = true
        completeRef.current?.(currentKind, currentId)
        ctx.clearRect(0, 0, width, height)
        return
      }

      raf = requestSceneFrame(draw)
    }

    resize()
    window.addEventListener('resize', resize)
    raf = requestSceneFrame(draw)

    return () => {
      disposed = true
      cancelSceneFrame(raf)
      if (boomTimer !== null) worldClock.clearTimeout(boomTimer)
      if (owlTimer !== null) worldClock.clearTimeout(owlTimer)
      clearCues()
      stopStartleCry()
      window.removeEventListener('resize', resize)
      surface.dispose()
    }
  }, [])

  // Owls live on the land, so their canvas sits above it; sky events stay behind the hills.
  const onLand = event?.kind === 'owl' || event?.kind === 'owl-army' || event?.kind === 'owl-ufo'
  return <canvas ref={canvasRef} className={`scene-canvas rare-sky-event-canvas${onLand ? ' rare-owl-canvas' : ''}`} aria-hidden="true" />
}

export function RareGroundEventLayer({ event, onComplete }: LayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const eventRef = useRef(event)
  const completeRef = useRef(onComplete)

  useEffect(() => { eventRef.current = event }, [event])
  useEffect(() => { completeRef.current = onComplete }, [onComplete])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    const surface = createCanvasSurface(canvas, ctx, 1.25)
    let raf = 0
    let currentId = -1
    let startedAt = 0
    let completed = false
    let lastRenderedAt = 0
    let fogField: {
      canvas: HTMLCanvasElement
      ctx: CanvasRenderingContext2D
      image: ImageData
      width: number
      height: number
      lastUpdate: number
    } | null = null

    const createFogField = () => {
      const fieldWidth = Math.max(180, Math.min(340, Math.round(width / 5)))
      const fieldHeight = Math.max(48, Math.min(88, Math.round(fieldWidth * 0.24)))
      const fieldCanvas = document.createElement('canvas')
      fieldCanvas.width = fieldWidth
      fieldCanvas.height = fieldHeight
      const fieldCtx = fieldCanvas.getContext('2d', { alpha: true })
      if (!fieldCtx) return null
      return {
        canvas: fieldCanvas,
        ctx: fieldCtx,
        image: fieldCtx.createImageData(fieldWidth, fieldHeight),
        width: fieldWidth,
        height: fieldHeight,
        lastUpdate: Number.NEGATIVE_INFINITY,
      }
    }

    const renderFogField = (elapsed: number, id: number) => {
      if (!fogField) fogField = createFogField()
      if (!fogField || elapsed - fogField.lastUpdate < 86) return
      fogField.lastUpdate = elapsed

      const t = elapsed * 0.0000105
      const seed = 611.7 + id * 17.9
      const data = fogField.image.data
      const fw = fogField.width
      const fh = fogField.height

      for (let y = 0; y < fh; y++) {
        const ny = y / Math.max(1, fh - 1)
        const lowerEnvelope = 1 - smoothStep((ny - 0.56) / 0.42)
        // The mist lies thickest right on the water line.
        const waterBand = Math.exp(-(((ny - 0.38) / 0.13) ** 2))

        for (let x = 0; x < fw; x++) {
          const nx = x / Math.max(1, fw - 1)
          const shear = (ny - 0.52) * 0.22
          const broadWarp = fbm2D(nx * 1.25 + t * 0.10, ny * 0.86 - t * 0.025, seed + 21.4) * 0.18
          const fineWarp = fbm2D(nx * 3.4 - t * 0.035, ny * 1.7 + 2.2, seed + 43.8) * 0.055
          const driftX = nx * 2.15 + t * (0.19 + ny * 0.07) + shear + broadWarp + fineWarp

          const broad = fbm2D(driftX, ny * 0.92 + 3.8, seed + 71.1)
          const medium = fbm2D(driftX * 2.35 + 5.2, ny * 1.85 - t * 0.045, seed + 104.6)
          const detail = fbm2D(driftX * 4.6 + 1.4, ny * 3.2 + t * 0.055, seed + 151.9)

          const ceiling = 0.06
            + fbm1D(nx * 1.48 + t * 0.07 + id * 0.13, seed + 203.7) * 0.075
            + fbm1D(nx * 3.3 - t * 0.035, seed + 251.2) * 0.028
          const verticalPresence = smoothStep((ny - ceiling) / 0.3) * lowerEnvelope
          const body = broad * 0.58 + medium * 0.30 + detail * 0.12
          const density = clamp01((body + 0.24) * 1.55) * verticalPresence

          const openPockets = smoothStep((fbm2D(nx * 1.12 - t * 0.055, ny * 0.72 + 6.4, seed + 319.5) + 0.20) / 0.72)
          const wisp = clamp01((medium + 0.25) * 1.45) * smoothStep((ny - 0.32) / 0.24)
          const lying = waterBand * clamp01((broad + 0.3) * 1.3) * (0.4 + openPockets * 0.6)
          const alpha = Math.pow(density, 1.28) * (0.42 + openPockets * 0.58) * 0.8 + wisp * 0.06 + lying * 0.55

          const i = (y * fw + x) * 4
          data[i] = 158
          data[i + 1] = 172
          data[i + 2] = 184
          data[i + 3] = Math.round(clamp01(alpha) * 84)
        }
      }

      fogField.ctx.putImageData(fogField.image, 0, 0)
    }

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      surface.resize(width, height)
      fogField = null
    }

    // Mist on the lake: it lies on the water, laps up into the shore forest
    // and drifts slowly, faintly moonlit. Drawn above the land.
    const drawFog = (elapsed: number, id: number) => {
      const duration = 86_000
      const fade = smoothStep(Math.min(elapsed / 12_000, (duration - elapsed) / 14_000))
      if (fade <= 0) return
      const floor = worldBaseY(height)
      const lakeTop = lakeTopY(width, height)
      const scale = Math.max(0.55, Math.min(1.3, height / 1080))
      const top = lakeTop - 46 * scale
      const depth = floor + 4 - top

      renderFogField(elapsed, id)
      if (!fogField) return

      ctx.save()
      ctx.globalAlpha = fade
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(fogField.canvas, -width * 0.035, top, width * 1.07, depth)

      ctx.restore()
    }

    const draw = (time: number) => {
      const requested = eventRef.current
      if (!requested || requested.kind !== 'ground-fog') {
        currentId = -1
        completed = false
        ctx.clearRect(0, 0, width, height)
        raf = requestSceneFrame(draw)
        return
      }

      if (requested.id !== currentId) {
        currentId = requested.id
        startedAt = time
        completed = false
        lastRenderedAt = 0
        if (fogField) fogField.lastUpdate = Number.NEGATIVE_INFINITY
      }

      const elapsed = time - startedAt
      if (time - lastRenderedAt < 30) {
        raf = requestSceneFrame(draw)
        return
      }
      lastRenderedAt = time
      ctx.clearRect(0, 0, width, height)
      drawFog(elapsed, currentId)

      if (!completed && elapsed >= 86_000) {
        completed = true
        completeRef.current?.('ground-fog', currentId)
        ctx.clearRect(0, 0, width, height)
        return
      }

      raf = requestSceneFrame(draw)
    }

    resize()
    window.addEventListener('resize', resize)
    raf = requestSceneFrame(draw)
    return () => {
      cancelSceneFrame(raf)
      window.removeEventListener('resize', resize)
      surface.dispose()
    }
  }, [])

  return <canvas ref={canvasRef} className="scene-canvas rare-ground-event-canvas" aria-hidden="true" />
}

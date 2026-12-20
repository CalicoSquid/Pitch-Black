import { useEffect, useRef } from 'react'
import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import { drawDistantDepth, drawLandSilhouette, lakeTopY, skylineY, fbm2D, seededFrac, clamp01, smoothStep } from '../world/distantLandscape'
import { lakeSignal, landLightAt } from '../world/landLight'
import { pitchWorld, worldBaseY } from '../world/worldState'
import { worldClock } from '../world/worldClock'
import { cabinLightsAt, drawCabinLights, drawCabinTree, drawShoreTrain, shoreLifeActive } from '../world/shoreLife'
import { treeIsUp } from '../world/christmas'
import { useMoon } from '../ui/useMoon'
import { meteorsOnWater, type MeteorOnWater } from '../world/meteorReflection'
import type { Scene } from '../types'

/**
 * The land is a secret. By default it is pure black: hills, trees and a lake
 * that only exist because the stars stop where they are. Light tells it: a
 * lightning strike or a supernova shows the whole place for a moment (always the
 * same place), the moon now and then lays a path across the water, fire warms
 * the water beside it, and dawn reveals everything.
 */

type LandProps = {
  /** The moon is up and unveiled: its light reaches the land. */
  moonVisible: boolean
  /** The weather now: rain rings the lake, snow freezes it, fire warms it. */
  scene: Scene
  /** Hide the whole layer (Pure black). */
  visible: boolean
  /** Review aid (?test=land): keep the moon's path showing. */
  forceGlimpse?: boolean
  /** Review aid (?test=cabin): someone wakes in the cabin every 40 seconds. */
  cabinTest?: boolean
}

const FRAME_MS = 70
// Moving lights on the shore need a steadier hand.
const SHORE_FRAME_MS = 33
const CABIN_TEST_EVERY = 40_000

// Where the moon sits: mirrors .global-moon in App.css.
function moonCentre(width: number, height: number) {
  const short = width > height * 1.35 && height <= 520
  const narrow = width <= 620
  const y = short ? 0.27 : narrow ? 0.37 : 0.395
  const size = short ? Math.max(78, Math.min(height * 0.27, 126)) : Math.max(128, Math.min(width * 0.21, 238))
  return { x: width * 0.5, y: height * y, radius: size * 0.48 }
}

/** The land as it is most of the night: solid black, hiding the stars behind it. */
function drawSilhouette(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.clearRect(0, 0, width, height)
  drawLandSilhouette(ctx, width, height)
}

/**
 * The moon's path on the water is rare: in about half of all 40-minute
 * stretches, a window of one to two and a half minutes when it fades in, lies
 * on the lake, and fades out. Fixed by the clock, so a recording shows the same.
 */
const GLIMPSE_SLOT = 40 * 60_000
function moonGlimpseAt(now: number) {
  const slot = Math.floor(now / GLIMPSE_SLOT)
  let level = 0
  for (const s of [slot - 1, slot]) {
    if (seededFrac(s * 1.618 + 0.31) > 0.5) continue
    const start = s * GLIMPSE_SLOT + (0.1 + seededFrac(s * 2.71 + 0.9) * 0.6) * GLIMPSE_SLOT
    const duration = 60_000 + seededFrac(s * 3.37 + 0.2) * 90_000
    const age = now - start
    if (age < 0 || age > duration) continue
    level = Math.max(level, smoothStep(clamp01(Math.min(age, duration - age) / 18_000)))
  }
  return level
}

function lakeSurfaceY(width: number, height: number) {
  return lakeTopY(width, height)
}

type Water = {
  /** 0 open water, 1 frozen over. */
  ice: number
  /** 0 still, 1 rain-beaten. */
  chop: number
  /** Water's own clock: slows to a stop as it freezes. */
  time: number
}

/** The moon's path on the water: short broken glints that drift and breathe. */
function drawMoonPath(ctx: CanvasRenderingContext2D, width: number, height: number, light: number, water: Water) {
  if (light < 0.01) return
  const base = worldBaseY(height)
  const top = lakeSurfaceY(width, height)
  const moon = moonCentre(width, height)
  const depth = base - top
  if (depth < 8) return

  const t = water.time / 1000
  const rows = Math.max(18, Math.round(depth / 1.8))
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'

  // The far waterline and the soft column under the glints.
  const line = ctx.createLinearGradient(moon.x - width * 0.35, 0, moon.x + width * 0.35, 0)
  line.addColorStop(0, 'rgba(180, 196, 210, 0)')
  line.addColorStop(0.5, `rgba(200, 212, 224, ${(0.09 * light).toFixed(4)})`)
  line.addColorStop(1, 'rgba(180, 196, 210, 0)')
  ctx.fillStyle = line
  ctx.fillRect(moon.x - width * 0.35, top, width * 0.7, 0.8)
  for (let y = top + 1; y < base; y += 2) {
    const v = (y - top) / depth
    const half = moon.radius * (0.35 + v * 1.1)
    const a = light * 0.028 * Math.pow(1 - v, 1.2)
    if (a < 0.002) continue
    const band = ctx.createLinearGradient(moon.x - half, 0, moon.x + half, 0)
    band.addColorStop(0, 'rgba(170, 186, 200, 0)')
    band.addColorStop(0.5, `rgba(185, 198, 210, ${a.toFixed(4)})`)
    band.addColorStop(1, 'rgba(170, 186, 200, 0)')
    ctx.fillStyle = band
    ctx.fillRect(moon.x - half, y, half * 2, 2)
  }
  for (let row = 0; row < rows; row++) {
    const v = row / (rows - 1) // 0 at the far shore, 1 at our feet
    const y = top + 1.5 + Math.pow(v, 1.35) * (depth - 2)
    // The path widens toward the viewer and is brightest just below the moon.
    // Rain scatters it wider; ice pulls it into a few long, still streaks.
    const halfWidth = moon.radius * (0.18 + v * 0.8) * (1 + water.chop * 0.5)
    const fade = Math.pow(1 - v, 0.9) * 0.85 + 0.15
    const glints = 3 + Math.floor(seededFrac(row * 3.17 + 1.3) * 4)
    for (let g = 0; g < glints; g++) {
      const seed = row * 17.3 + g * 5.9
      // Slow drift: each glint wanders, swells and vanishes on its own clock.
      const wander = fbm2D(t * (0.11 + water.chop * 0.25) + seed, row * 0.37, 71.3)
      const breathe = 0.5 + 0.5 * Math.sin(t * (0.5 + seededFrac(seed) * 0.9) * (1 + water.chop * 2.5) + seed * 2.1)
      const x = moon.x + wander * halfWidth * 1.6
      const length = (2.5 + seededFrac(seed + 2.2) * 9) * (0.55 + v * 0.9) * (1 + water.ice * 1.6) * (1 - water.chop * 0.45)
      const alpha = light * fade * Math.pow(breathe, 1.8) * (0.18 + seededFrac(seed + 4.4) * 0.22) * (1 - water.ice * 0.45)
      if (alpha < 0.004) continue
      ctx.fillStyle = `rgba(214, 224, 233, ${alpha.toFixed(3)})`
      ctx.fillRect(x - length / 2, y, length, 0.9 + v * 0.5)
    }
  }

  ctx.restore()
}

/**
 * A big meteor in the lake: the sky's height is squashed into the water's
 * depth and flipped, so a falling meteor's reflection climbs toward the far
 * shore and is gone as the meteor drops behind the land. Open water breaks the
 * streak into wobbling horizontal glints (rain scatters them wider); ice holds
 * a dimmer, cleaner line.
 */
function drawMeteorsOnWater(ctx: CanvasRenderingContext2D, width: number, height: number, meteors: MeteorOnWater[], water: Water, now: number) {
  if (meteors.length === 0) return
  const top = lakeSurfaceY(width, height)
  const depth = worldBaseY(height) - top
  if (depth < 8 || top <= 0) return
  const seconds = now / 1000
  const frozen = water.ice > 0.5
  const chop = water.chop * (1 - water.ice)
  const mirrorY = (y: number) => top + ((top - y) / top) * depth * 0.96

  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (const meteor of meteors) {
    const [r, g, b] = meteor.rgb
    // Only what is still in open sky has a reflection: the parts behind the
    // mountains (or below the far shore) are hidden on the water too.
    const hx = meteor.x
    const hy = meteor.y
    const tx = meteor.tailX
    const ty = meteor.tailY
    const inSky = (x: number, y: number) => y >= 0 && y < skylineY(x, width, height) - 0.5
    const headInSky = inSky(hx, hy)
    const mhy = mirrorY(Math.min(hy, top - 1))
    const mty = mirrorY(Math.min(ty, top - 1))
    const strength = meteor.alpha * (frozen ? 0.32 : 0.6)

    // The streak: one soft line, tail to head, broken by gaps that drift with
    // the water (ice keeps it whole and still).
    const line = ctx.createLinearGradient(tx, mty, hx, mhy)
    line.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`)
    line.addColorStop(0.7, `rgba(${r}, ${g}, ${b}, ${(strength * 0.35).toFixed(4)})`)
    line.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${(strength * 0.8).toFixed(4)})`)
    ctx.strokeStyle = line
    ctx.lineWidth = frozen ? 0.7 : 1 + chop * 0.6
    if (!frozen) {
      ctx.setLineDash([9 - chop * 4, 2.5 + chop * 3])
      ctx.lineDashOffset = -seconds * (14 + chop * 30)
    }
    ctx.beginPath()
    let drawn = false
    let open = false
    const samples = 28
    for (let i = 0; i <= samples; i += 1) {
      const f = i / samples // 0 at the tail, 1 at the head
      const x = tx + (hx - tx) * f
      const y = ty + (hy - ty) * f
      if (!inSky(x, y)) { open = false; continue }
      const my = mirrorY(y)
      if (open) ctx.lineTo(x, my)
      else ctx.moveTo(x, my)
      open = true
      drawn = true
    }
    if (drawn) ctx.stroke()
    ctx.setLineDash([])
    if (!headInSky) continue

    // Under the head, a short shimmering column: the bright point smeared
    // toward us by the ripples, as the moon's path is.
    const rows = frozen ? 1 : 4
    for (let row = 0; row < rows; row += 1) {
      const y = mhy + row * (1.6 + chop)
      if (y > top + depth) break
      const fade = 1 - row / (rows + 0.5)
      const wobble = frozen ? 0 : Math.sin(seconds * 7.3 + row * 2.1 + meteor.x * 0.02) * (0.8 + chop * 2.5)
      const half = (2.4 + row * 1.1 + chop * 3) * (frozen ? 0.8 : 1)
      const a = strength * fade * (0.75 + 0.25 * Math.sin(seconds * 11 + row * 1.7))
      const glint = ctx.createLinearGradient(hx + wobble - half, 0, hx + wobble + half, 0)
      glint.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`)
      glint.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${a.toFixed(4)})`)
      glint.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
      ctx.fillStyle = glint
      ctx.fillRect(hx + wobble - half, y - 0.4, half * 2, 0.9)
    }

    // A faint bloom where the head meets the water.
    const radius = 6 + chop * 4
    const glow = ctx.createRadialGradient(hx, mhy, 0, hx, mhy, radius)
    glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(strength * 0.22).toFixed(4)})`)
    glow.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
    ctx.fillStyle = glow
    ctx.fillRect(hx - radius, mhy - radius * 0.45, radius * 2, radius * 0.9)
  }
  ctx.restore()
}

/** Ice: a faint sheen of long still lines and a few hairline cracks. */
/** The aurora's curtains, broken into slow green streaks on the water. */
function drawAuroraOnWater(ctx: CanvasRenderingContext2D, width: number, height: number, level: number, water: { ice: number; chop: number }, now: number) {
  if (level < 0.01) return
  const top = lakeSurfaceY(width, height)
  const depth = worldBaseY(height) - top
  const seconds = now / 1000
  const calm = 1 - water.chop * 0.6
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  for (let i = 0; i < 7; i++) {
    const seed = i * 5.3 + 1.1
    const x = width * (0.06 + seededFrac(seed) * 0.88) + Math.sin(seconds * 0.11 + seed) * width * 0.02
    const w = width * (0.025 + seededFrac(seed + 2.2) * 0.05)
    const pulse = 0.55 + 0.45 * Math.sin(seconds * (0.16 + seededFrac(seed + 4.1) * 0.12) + seed * 3)
    const a = level * pulse * calm * (water.ice > 0.5 ? 0.6 : 1) * 0.3
    // Broken into rows that wobble, like any reflection on moving water,
    // each row feathered at its sides and fading with depth.
    const rows = Math.max(6, Math.round(depth / 3))
    for (let r = 0; r < rows; r++) {
      const v = r / rows
      const y = top + v * depth
      const wobble = Math.sin(seconds * 0.9 + r * 1.7 + seed) * w * 0.12 * (0.4 + water.chop)
      const half = (w * (1 - v * 0.35)) / 2
      const rowA = a * (1 - v) * (0.75 + 0.25 * Math.sin(r * 2.3 + seconds * 1.3 + seed))
      const cx = x + wobble
      const g = ctx.createLinearGradient(cx - half, 0, cx + half, 0)
      g.addColorStop(0, 'rgba(120, 236, 168, 0)')
      g.addColorStop(0.5, `rgba(120, 236, 168, ${rowA.toFixed(4)})`)
      g.addColorStop(1, 'rgba(120, 236, 168, 0)')
      ctx.fillStyle = g
      ctx.fillRect(cx - half, y, half * 2, Math.max(1, depth / rows - 1))
    }
  }
  ctx.restore()
}

function drawIce(ctx: CanvasRenderingContext2D, width: number, height: number, light: number, ice: number) {
  if (ice < 0.02) return
  const base = worldBaseY(height)
  const top = lakeSurfaceY(width, height)
  const depth = base - top
  const moon = moonCentre(width, height)
  ctx.save()
  ctx.lineWidth = 0.7
  for (let i = 0; i < 9; i++) {
    const v = Math.pow(seededFrac(i * 7.7 + 3.1), 0.8)
    const y = top + 2 + v * (depth - 4)
    const x = width * (0.04 + seededFrac(i * 4.3 + 1.9) * 0.8)
    const length = width * (0.08 + seededFrac(i * 9.1 + 0.4) * 0.22)
    const near = Math.exp(-Math.pow((x + length / 2 - moon.x) / (width * 0.25), 2))
    const a = ice * (0.012 + light * (0.018 + near * 0.05))
    const sheen = ctx.createLinearGradient(x, 0, x + length, 0)
    sheen.addColorStop(0, 'rgba(200, 214, 228, 0)')
    sheen.addColorStop(0.5, `rgba(200, 214, 228, ${a.toFixed(4)})`)
    sheen.addColorStop(1, 'rgba(200, 214, 228, 0)')
    ctx.fillStyle = sheen
    ctx.fillRect(x, y, length, 0.8)
  }
  // Cracks only show once it has properly frozen.
  const crack = clamp01((ice - 0.6) / 0.4)
  if (crack > 0.01) {
    ctx.strokeStyle = `rgba(190, 204, 218, ${(crack * (0.03 + light * 0.05)).toFixed(4)})`
    for (let c = 0; c < 4; c++) {
      let x = width * (0.2 + seededFrac(c * 13.7 + 2.2) * 0.6)
      let y = top + depth * (0.25 + seededFrac(c * 5.3 + 8.1) * 0.6)
      ctx.beginPath()
      ctx.moveTo(x, y)
      for (let s = 0; s < 6; s++) {
        x += (seededFrac(c * 31 + s * 3.3) - 0.3) * 26
        y += (seededFrac(c * 17 + s * 7.9) - 0.5) * 3
        ctx.lineTo(x, Math.max(top + 1, Math.min(base - 1, y)))
      }
      ctx.stroke()
    }
  }
  ctx.restore()
}

type Ripple = { x: number; v: number; born: number; life: number; size: number }

/** Rain on the lake: small rings, flattened by distance, lit where they cross the moon. */
function drawRipples(ctx: CanvasRenderingContext2D, width: number, height: number, light: number, ripples: Ripple[], now: number) {
  if (ripples.length === 0) return
  const base = worldBaseY(height)
  const top = lakeSurfaceY(width, height)
  const depth = base - top
  const moon = moonCentre(width, height)
  ctx.save()
  ctx.lineWidth = 0.7
  for (const ripple of ripples) {
    const age = (now - ripple.born) / ripple.life
    if (age < 0 || age >= 1) continue
    const y = top + 1.5 + Math.pow(ripple.v, 1.35) * (depth - 2)
    const radius = ripple.size * (2 + 9 * ripple.v) * Math.pow(age, 0.6)
    const pathHalf = moon.radius * (0.3 + ripple.v * 1.1)
    const inPath = Math.exp(-Math.pow((ripple.x - moon.x) / pathHalf, 2))
    const a = Math.pow(1 - age, 1.6) * light * inPath * 0.4
    if (a < 0.003) continue
    ctx.strokeStyle = `rgba(196, 208, 220, ${a.toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(ripple.x, y, radius, Math.max(0.6, radius * 0.24), 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

type FireSpot = { x: number; heat: number }

/** Where the fire burns along the near shore, grouped into a few warm spots. */
function readFire(width: number): FireSpot[] {
  const ember = pitchWorld.ember
  const n = ember.length
  if (n < 3) return []
  const spots: FireSpot[] = []
  const group = Math.max(1, Math.round(n / 64))
  for (let start = 0; start < n; start += group) {
    let heat = 0
    for (let i = start; i < Math.min(n, start + group); i++) heat = Math.max(heat, ember[i])
    // Most fire is a low smoulder (~0.04); a fresh blaze runs past 0.3.
    if (heat > 0.012) spots.push({ x: ((start + group / 2) / (n - 1)) * width, heat: Math.pow(clamp01(heat / 0.3), 0.7) })
  }
  return spots
}

/** Firelight spilling across the black water behind the flames. */
function drawFireOnWater(ctx: CanvasRenderingContext2D, width: number, height: number, spots: FireSpot[], ice: number, now: number) {
  if (spots.length === 0) return
  const base = worldBaseY(height)
  const top = lakeSurfaceY(width, height)
  const depth = base - top
  const t = now / 1000
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, top, width, depth)
  ctx.clip()
  ctx.globalCompositeOperation = 'lighter'
  for (const spot of spots) {
    const flicker = 0.78 + 0.22 * Math.sin(t * 6.3 + spot.x * 0.05) * Math.sin(t * 2.9 + spot.x * 0.013)
    const reach = 40 + spot.heat * 60
    // Each patch of fire throws its own uneven reach, so a long burn reads as
    // separate pools of light rather than one flat band.
    const tall = depth * (0.25 + spot.heat * 0.4) * (0.6 + seededFrac(spot.x * 0.013) * 0.8)
    ctx.save()
    ctx.translate(spot.x, base)
    ctx.scale(1, tall / reach)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, reach)
    glow.addColorStop(0, `rgba(255, 146, 64, ${(0.12 * spot.heat * flicker).toFixed(4)})`)
    glow.addColorStop(0.45, `rgba(255, 140, 60, ${(0.04 * spot.heat * flicker).toFixed(4)})`)
    glow.addColorStop(1, 'rgba(255, 146, 64, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(-reach, -reach, reach * 2, reach * 2)
    ctx.restore()
    // A few warm glints wobbling on the water (smeared flat on ice).
    for (let g = 0; g < 3; g++) {
      const seed = spot.x * 0.37 + g * 4.1
      const v = 0.45 + seededFrac(seed) * 0.5
      const y = top + v * depth
      const wobble = Math.sin(t * (1.7 + g) + seed) * (6 - ice * 5)
      const length = (3 + seededFrac(seed + 1.1) * 6) * (1 + ice * 1.5)
      const a = spot.heat * flicker * (0.12 + seededFrac(seed + 2.7) * 0.12)
      ctx.fillStyle = `rgba(255, 176, 102, ${a.toFixed(3)})`
      ctx.fillRect(spot.x + wobble - length / 2, y, length, 0.9)
    }
  }
  ctx.restore()
}

function meanSnow() {
  const drifts = pitchWorld.drifts
  if (drifts.length < 3) return 0
  let sum = 0
  for (let i = 0; i < drifts.length; i++) sum += drifts[i]
  return clamp01(sum / drifts.length / 14)
}

function meanIce() {
  const ice = pitchWorld.ice
  if (ice.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ice.length; i++) sum += ice[i]
  return clamp01((sum / ice.length) * 1.5)
}

export function NightLandLayer({ moonVisible, visible, scene, forceGlimpse = false, cabinTest = false }: LandProps) {
  const moon = useMoon()
  const staticRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  // Brightness of moonlight on the land: phase times "is it up and unveiled".
  const targetLight = moonVisible ? 0.25 + 0.75 * moon.illumination : 0
  const targetRef = useRef(targetLight)
  const sceneRef = useRef(scene)
  const forceRef = useRef(forceGlimpse)
  useEffect(() => { forceRef.current = forceGlimpse }, [forceGlimpse])
  const cabinTestRef = useRef(cabinTest)
  useEffect(() => { cabinTestRef.current = cabinTest }, [cabinTest])
  useEffect(() => { targetRef.current = targetLight }, [targetLight])
  useEffect(() => { sceneRef.current = scene }, [scene])

  useEffect(() => {
    const staticCanvas = staticRef.current
    const liveCanvas = liveRef.current
    if (!staticCanvas || !liveCanvas) return
    const sctx = staticCanvas.getContext('2d')
    const lctx = liveCanvas.getContext('2d')
    if (!sctx || !lctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    let light = targetRef.current
    let snow = meanSnow()
    let drawnSize = ''
    let wasLit = false
    let hadMeteors = false
    let last = Number.NEGATIVE_INFINITY
    let lastRead = Number.NEGATIVE_INFINITY
    let fire: FireSpot[] = []
    let raf = 0
    const water: Water = { ice: meanIce(), chop: sceneRef.current === 'rain' ? 1 : 0, time: 0 }
    let ripples: Ripple[] = []
    let rippleDebt = 0
    const staticSurface = createCanvasSurface(staticCanvas, sctx, 1.5, () => { drawnSize = '' })
    const liveSurface = createCanvasSurface(liveCanvas, lctx, 1.5)

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      staticSurface.resize(width, height)
      liveSurface.resize(width, height)
      drawnSize = ''
    }

    const draw = (time: number) => {
      raf = requestSceneFrame(draw)
      const now = worldClock.now()
      const lit = landLightAt(now)
      // Flashes are brief: while the land is lit, draw every frame.
      const cabinEvery = cabinTestRef.current ? CABIN_TEST_EVERY : undefined
      const shore = shoreLifeActive(now, cabinEvery)
      // A meteor on the water moves fast: full frame rate while one is there.
      const meteors = meteorsOnWater(now)
      const meteorsNow = meteors.length > 0
      if (time - last < (shore ? SHORE_FRAME_MS : FRAME_MS) && lit.level < 0.001 && !wasLit && !meteorsNow && !hadMeteors) return
      hadMeteors = meteorsNow
      const dt = Math.min(500, Math.max(0, time - last))
      last = time
      const seconds = dt / 1000
      const currentScene = sceneRef.current
      light += (targetRef.current - light) * (1 - Math.exp(-dt / 2400))

      if (now - lastRead > 400) {
        lastRead = now
        snow = meanSnow()
        fire = readFire(width)
      }

      // The lake keeps its own slow memory of the weather: it freezes over a
      // few minutes of snow, thaws in rain, and fire nearby breaks it fastest.
      const heat = fire.reduce((sum, spot) => sum + spot.heat, 0) / 8
      if (currentScene === 'snow') water.ice += seconds / 240 * (1 - clamp01(heat))
      else if (currentScene === 'rain') water.ice -= seconds / 150
      else water.ice -= seconds / (heat > 0.05 ? 90 : 900)
      water.ice = clamp01(water.ice - heat * seconds / 60)
      water.chop += ((currentScene === 'rain' ? 1 : 0) - water.chop) * (1 - Math.exp(-dt / 3000))
      water.time += dt * (1 - water.ice * 0.92)
      lakeSignal.ice = water.ice

      const size = `${width}x${height}`
      if (size !== drawnSize) {
        drawSilhouette(sctx, width, height)
        drawnSize = size
      }

      // The moon on the water, only in its rare windows.
      const moonOnWater = light * (forceRef.current ? 1 : moonGlimpseAt(now))

      // New rain rings (they only show where they cross the moon's path).
      const rate = moonOnWater > 0.01 ? water.chop * (1 - water.ice) * 70 * (width / 1600) : 0
      rippleDebt += rate * seconds
      while (rippleDebt >= 1) {
        rippleDebt -= 1
        ripples.push({
          x: Math.random() * width,
          v: Math.pow(Math.random(), 0.7),
          born: now - Math.random() * dt,
          life: 700 + Math.random() * 600,
          size: 0.7 + Math.random() * 0.6,
        })
      }
      ripples = ripples.filter((ripple) => now - ripple.born < ripple.life)

      lctx.clearRect(0, 0, width, height)
      const tone = lit.kind === 'dawn' ? 'dawn' : lit.kind === 'aurora' ? 'aurora' : 'night'
      drawDistantDepth(lctx, width, height, lit.level, tone, snow)
      if (lit.kind === 'aurora') drawAuroraOnWater(lctx, width, height, lit.level, water, now)
      drawIce(lctx, width, height, Math.max(moonOnWater, lit.level), water.ice * Math.max(moonOnWater, lit.level))
      drawMoonPath(lctx, width, height, moonOnWater, water)
      drawRipples(lctx, width, height, moonOnWater, ripples, now)
      drawFireOnWater(lctx, width, height, fire, water.ice, now)
      drawMeteorsOnWater(lctx, width, height, meteors, water, now)
      if (treeIsUp(worldClock.wallNow())) drawCabinTree(lctx, width, height, water.chop, water.ice, now)
      if (shore) {
        const cabin = cabinLightsAt(now, cabinEvery)
        if (cabin) drawCabinLights(lctx, width, height, cabin, water.chop, water.ice, now)
        drawShoreTrain(lctx, width, height, lit.level, water.chop, water.ice, now)
      }
      wasLit = lit.level >= 0.001
    }

    resize()
    window.addEventListener('resize', resize)
    raf = requestSceneFrame(draw)
    return () => {
      cancelSceneFrame(raf)
      window.removeEventListener('resize', resize)
      staticSurface.dispose()
      liveSurface.dispose()
    }
  }, [])

  return (
    <div className="night-land" style={{ opacity: visible ? 1 : 0 }} aria-hidden="true">
      <canvas className="scene-canvas night-land-canvas" ref={staticRef} />
      <canvas className="scene-canvas night-land-canvas" ref={liveRef} />
    </div>
  )
}

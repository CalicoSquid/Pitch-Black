import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import { useEffect, useRef } from 'react'
import type { Scene } from '../types'
import { ambientLanternSignal, ambientTrainSignal } from '../world/ambientLifeSignal'
import { ensureWorld, pitchWorld, standingWaterSurfaceY, worldIndexAt } from '../world/worldState'
import {
  createTerrainRenderCache,
  drawFrozenSkin,
  drawStandingWater,
  drawTerrain,
  invalidateTerrainRenderCache,
  type TerrainRenderCache,
} from '../world/worldRendering'
import { worldClock } from '../world/worldClock'
import { moonAt } from '../world/moon'
import { landLightAt } from '../world/landLight'
import { THAW_HOLD_SECONDS, snowTest, thawDrifts } from '../world/snowDrifts'

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

function seeded(seed: number) {
  const n = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return n - Math.floor(n)
}

function drawAmbientLantern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cache: TerrainRenderCache,
) {
  if (!ambientLanternSignal.active || ambientLanternSignal.alpha < 0.002) return
  if (cache.groundY.length < 3 || cache.snowY.length < 3) return

  const signal = ambientLanternSignal
  const direction = signal.direction
  const scale = signal.scale * Math.max(0.92, Math.min(1.08, width / 1200))
  const seed = signal.id * 0.714 + direction * 0.22
  const stepPhase = signal.walking ? signal.stepPhase : 0
  const alternatingFoot = signal.stepIndex % 2 === 0 ? 1 : -1
  const stepSeed = seed + signal.stepIndex * 5.37
  const phaseSkew = (seeded(stepSeed + 11.2) - 0.5) * 0.11
  const gaitPhase = clamp01(stepPhase + phaseSkew * Math.sin(stepPhase * Math.PI))
  const transfer = Math.sin(gaitPhase * Math.PI)
  const plant = Math.cos(gaitPhase * Math.PI * 2)
  const reactionEnergy = signal.reaction === 'panic' ? 1.52 : signal.reaction === 'returning' ? 1.10 : 1
  const swayAmount = (0.72 + seeded(stepSeed + 3.8) * 0.56) * reactionEnergy
  const swingAmount = (0.68 + seeded(stepSeed + 7.1) * 0.72) * reactionEnergy
  const bobAmount = (0.72 + seeded(stepSeed + 9.6) * 0.50) * reactionEnergy
  const bodySway = alternatingFoot * transfer * swayAmount
  const handSwing = alternatingFoot * Math.sin(gaitPhase * Math.PI + 0.16 + phaseSkew) * swingAmount
  // Ducking under a near strike: the whole carrier drops, so the lamp sinks
  // and the dark bite out of its aura gets shorter.
  const handHeight = (15.6 + seeded(seed + 1.3) * 2.8) * scale * (1 - 0.36 * signal.crouch)
  const lanternOffsetX = direction * (4.4 + seeded(seed + 4.4) * 1.5 + (signal.reaction === 'looking' ? 2.6 : 0)) + handSwing * 1.72 * scale + signal.lampSwing * scale
  const startleJolt = signal.reaction === 'panic' && !signal.walking ? -1.9 * scale : 0
  const lanternBob = signal.walking
    ? (-transfer * 1.28 * bobAmount + plant * 0.18) * scale
    : 0.18 * Math.sin(signal.progress * Math.PI * 7.3 + seed) + startleJolt
  const centerX = signal.x
  const index = worldIndexAt(centerX, width)
  const groundY = cache.groundY[index]
  const snowY = cache.snowY[index]
  const waterY = standingWaterSurfaceY(height)
  const pooled = Number.isFinite(waterY) && groundY > waterY + 0.25
  const waterFill = pooled ? Math.max(0, Math.min(1, pitchWorld.water[index] * 0.55 + pitchWorld.waterLevel * 1.18)) : 0
  const iceFill = pooled ? Math.max(0, Math.min(1, pitchWorld.ice[index])) : 0
  let surfaceY = snowY
  if (pooled && Math.max(waterFill, iceFill) > 0.05) surfaceY = Math.min(surfaceY, waterY)

  const lanternX = centerX + lanternOffsetX
  // Looking at a fire: the lamp is lifted and held out toward it.
  const lookLift = signal.reaction === 'looking' ? -4.2 * scale : 0
  const lanternY = surfaceY - handHeight + lanternBob + lookLift
  const alpha = signal.alpha
  const warmAlpha = alpha * (0.74 + seeded(seed + 5.7) * 0.12)
  const coreRadius = (1.85 + seeded(seed + 8.2) * 0.24) * scale
  const glowRadius = coreRadius * 5.4

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (pooled && Math.max(waterFill, iceFill) > 0.05) {
    const reflectAlpha = alpha * (waterFill > iceFill ? 0.30 + waterFill * 0.18 : 0.15 + iceFill * 0.10)
    const reflectedY = waterY + (waterY - lanternY) * (waterFill > iceFill ? 0.94 : 0.84)
    const reflectRadius = glowRadius * (waterFill > iceFill ? 0.58 : 0.40)
    const reflectWidth = (4.8 + scale * 2.5) * (waterFill > iceFill ? 1 : 0.92)

    const reflectGlow = ctx.createRadialGradient(lanternX, reflectedY, 0, lanternX, reflectedY, reflectRadius)
    reflectGlow.addColorStop(0, `rgba(255, 214, 148, ${reflectAlpha * 0.20})`)
    reflectGlow.addColorStop(0.55, `rgba(236, 156, 72, ${reflectAlpha * 0.08})`)
    reflectGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = reflectGlow
    ctx.beginPath()
    ctx.ellipse(lanternX, reflectedY, reflectWidth, Math.max(2.4, reflectRadius * 0.82), 0, 0, Math.PI * 2)
    ctx.fill()

    // Keep the reflection watery: broken horizontal glints only. A vertical line
    // reads as a glowing pole beneath the lantern rather than reflected light.
    const glintCount = waterFill > iceFill ? 3 : 2
    for (let glint = 0; glint < glintCount; glint += 1) {
      const depth = glint / Math.max(1, glintCount - 1)
      const glintY = waterY + 0.35 + depth * reflectRadius * 0.78
      const wobble = Math.sin(signal.progress * Math.PI * 13.2 + seed + glint * 2.1) * (0.8 + depth * 0.9) * scale
      const halfWidth = reflectWidth * (0.62 - depth * 0.17)
      ctx.strokeStyle = waterFill > iceFill
        ? `rgba(245, 193, 116, ${reflectAlpha * (0.42 - depth * 0.12)})`
        : `rgba(218, 229, 237, ${reflectAlpha * (0.24 - depth * 0.07)})`
      ctx.lineWidth = waterFill > iceFill ? 0.62 : 0.48
      ctx.beginPath()
      ctx.moveTo(lanternX - halfWidth + wobble, glintY)
      ctx.lineTo(lanternX - halfWidth * 0.18 + wobble * 0.35, glintY)
      ctx.moveTo(lanternX + halfWidth * 0.12 + wobble * 0.18, glintY)
      ctx.lineTo(lanternX + halfWidth * 0.78 + wobble, glintY)
      ctx.stroke()
    }
  }

  const groundGlow = ctx.createRadialGradient(centerX + direction * 1.4 * scale, surfaceY + 0.8, 0, centerX + direction * 1.4 * scale, surfaceY + 0.8, 14.5 * scale)
  groundGlow.addColorStop(0, `rgba(255, 193, 116, ${warmAlpha * 0.082})`)
  groundGlow.addColorStop(0.52, `rgba(229, 144, 67, ${warmAlpha * 0.032})`)
  groundGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = groundGlow
  ctx.beginPath()
  ctx.ellipse(centerX + direction * 1.4 * scale, surfaceY + 0.8, 14.5 * scale, 4.6 * scale, 0, 0, Math.PI * 2)
  ctx.fill()

  // The carrier stays invisible. A narrow moving bite out of the lantern aura is
  // enough to imply a body occupying space without ever drawing a person sprite.
  ctx.fillStyle = `rgba(0, 0, 0, ${alpha * 0.34})`
  ctx.beginPath()
  ctx.ellipse(
    centerX - direction * 0.55 * scale + bodySway * 0.32 * scale,
    surfaceY - handHeight * 0.48,
    2.25 * scale,
    handHeight * 0.50,
    direction * -0.035,
    0,
    Math.PI * 2,
  )
  ctx.fill()

  ctx.strokeStyle = `rgba(31, 24, 14, ${alpha * 0.58})`
  ctx.lineWidth = 0.72 * scale
  ctx.beginPath()
  ctx.moveTo(centerX + direction * 0.35 * scale, surfaceY - handHeight * 0.60)
  ctx.lineTo(lanternX - direction * 0.20 * scale, lanternY + coreRadius * 0.55)
  ctx.stroke()

  ctx.strokeStyle = `rgba(40, 30, 18, ${alpha * 0.56})`
  ctx.lineWidth = 0.72 * scale
  ctx.beginPath()
  ctx.moveTo(lanternX - coreRadius * 0.72, lanternY - coreRadius * 0.92)
  ctx.quadraticCurveTo(lanternX, lanternY - coreRadius * 1.95, lanternX + coreRadius * 0.72, lanternY - coreRadius * 0.92)
  ctx.stroke()

  const glow = ctx.createRadialGradient(lanternX, lanternY, 0, lanternX, lanternY, glowRadius)
  glow.addColorStop(0, `rgba(255, 236, 194, ${warmAlpha * 0.88})`)
  glow.addColorStop(0.22, `rgba(255, 196, 116, ${warmAlpha * 0.46})`)
  glow.addColorStop(0.58, `rgba(236, 141, 56, ${warmAlpha * 0.12})`)
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(lanternX, lanternY, glowRadius, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = `rgba(28, 20, 10, ${alpha * 0.62})`
  ctx.fillRect(lanternX - coreRadius * 0.92, lanternY - coreRadius * 1.10, coreRadius * 1.84, coreRadius * 2.1)
  ctx.fillStyle = `rgba(255, 204, 126, ${warmAlpha})`
  ctx.fillRect(lanternX - coreRadius * 0.46, lanternY - coreRadius * 0.60, coreRadius * 0.92, coreRadius * 1.22)
  ctx.fillStyle = `rgba(255, 244, 220, ${warmAlpha * 0.72})`
  ctx.fillRect(lanternX - coreRadius * 0.14, lanternY - coreRadius * 0.28, coreRadius * 0.28, coreRadius * 0.56)

  ctx.restore()
}

type Footprint = { x: number; born: number; foot: number; scale: number }

/** Footprints fill back in over this long; falling snow fills them faster. */
const PRINT_LIFE_MS = 9 * 60_000
const PRINT_LIFE_SNOWING_MS = 3 * 60_000

/**
 * The lantern walker's footprints in the snow: small dark dents along the
 * crest line that the lamp lights as it passes and that slowly fill back in.
 */
function drawFootprints(
  ctx: CanvasRenderingContext2D,
  width: number,
  prints: Footprint[],
  cache: TerrainRenderCache,
  now: number,
  snowing: boolean,
  shine: number,
) {
  const life = snowing ? PRINT_LIFE_SNOWING_MS : PRINT_LIFE_MS
  const lamp = ambientLanternSignal.active ? ambientLanternSignal : null
  ctx.save()
  for (const print of prints) {
    const age = now - print.born
    if (age < 0 || age > life) continue
    const index = worldIndexAt(print.x, width)
    const depth = cache.snowDepth[index] ?? 0
    if (depth < 1.2) continue
    const fresh = 1 - age / life
    const lampNear = lamp ? Math.max(0, 1 - Math.abs(lamp.x - print.x) / (38 * lamp.scale)) * lamp.alpha : 0
    const alpha = Math.pow(fresh, 1.5) * Math.min(1, depth / 4) * (0.34 + Math.min(1, shine) * 0.2 + lampNear * 0.3)
    const y = cache.snowY[index] + 1.0 + print.foot * 0.5
    const rx = 2.3 * print.scale
    // Carve the dent out of the snow itself, so the crest line breaks there.
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.85, alpha * 1.7)})`
    ctx.beginPath()
    ctx.ellipse(print.x, y, rx, 1.05 * print.scale, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
    // The lamp catches the far lip of each dent.
    if (lampNear > 0.02) {
      ctx.fillStyle = `rgba(255, 214, 158, ${lampNear * fresh * 0.22})`
      ctx.beginPath()
      ctx.ellipse(print.x, y + 1.1 * print.scale, rx * 0.8, 0.4 * print.scale, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

export function WorldBaseScene({ scene }: { scene: Scene }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef(scene)

  useEffect(() => {
    sceneRef.current = scene
  }, [scene])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight

    let raf = 0
    let idleTimer = 0
    let last = worldClock.now()
    const minFrameMs = 30
    let light = sceneRef.current === 'snow' ? 1 : 0.82
    let idleCleared = false
    let materialTick = 0
    let snowQuietFor = THAW_HOLD_SECONDS
    let moonLight = moonAt(worldClock.wallNow()).illumination
    let moonReadAt = worldClock.now()
    let prints: Footprint[] = []
    let lastStep = -1
    let lastWalker = -1
    const terrainCache = createTerrainRenderCache()
    const surface = createCanvasSurface(canvas, ctx, 1.5, () => invalidateTerrainRenderCache(terrainCache))

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      surface.resize(width, height)
      invalidateTerrainRenderCache(terrainCache)
      ensureWorld(width, height)
    }

    const targetLight = () => {
      if (sceneRef.current === 'snow') return 1
      if (sceneRef.current === 'rain') return 0.82
      if (sceneRef.current === 'ember') return 0.42
      if (sceneRef.current === 'calm') return 0.58
      return 0
    }

    // Each new step of the lantern walker leaves a print where there is snow.
    const recordFootprint = (now: number) => {
      const lamp = ambientLanternSignal
      if (!lamp.active || !lamp.walking) return
      if (lamp.id !== lastWalker) {
        lastWalker = lamp.id
        lastStep = lamp.stepIndex
        return
      }
      if (lamp.stepIndex === lastStep) return
      lastStep = lamp.stepIndex
      const index = worldIndexAt(lamp.x, width)
      if ((pitchWorld.drifts[index] ?? 0) < 1.5) return
      const foot = lamp.stepIndex % 2 === 0 ? 1 : -1
      prints.push({ x: lamp.x + foot * 0.9 * lamp.scale, born: now, foot, scale: lamp.scale })
      if (prints.length > 160) prints.splice(0, prints.length - 160)
    }

    const draw = (time: number) => {
      raf = requestSceneFrame(draw)
      const frameElapsed = time - last
      if (frameElapsed < minFrameMs) return

      const dt = Math.min(66, frameElapsed)
      last = time
      const blend = 1 - Math.exp(-dt / 950)
      light += (targetLight() - light) * blend

      // Standing water is aftermath, not a permanent terrain replacement. Even
      // untouched water slowly drains/evaporates over real time; frozen water
      // lingers longer. The water/ice surface remains one coherent level plane.
      const materialElapsed = Math.min(1000, frameElapsed)
      const dtSeconds = materialElapsed / 1000
      const currentScene = sceneRef.current
      if (currentScene !== 'rain' && (pitchWorld.waterLevel > 0 || pitchWorld.wetness > 0)) {
        const recessionPerSecond = currentScene === 'snow'
          ? 1 / 5400
          : currentScene === 'ember'
            ? 1 / 3600
            : 1 / 3000
        pitchWorld.waterLevel = Math.max(0, pitchWorld.waterLevel - recessionPerSecond * dtSeconds)
        pitchWorld.wetness = Math.max(0, pitchWorld.wetness - recessionPerSecond * dtSeconds * 0.55)
      }

      materialTick += materialElapsed
      if (materialTick >= 240) {
        const tickSeconds = materialTick / 1000
        materialTick = 0
        // Snow that has stopped falling settles away over half an hour or so.
        if (currentScene === 'snow') snowQuietFor = 0
        else {
          snowQuietFor += tickSeconds * snowTest.thawSpeed
          if (snowQuietFor > THAW_HOLD_SECONDS) thawDrifts(tickSeconds)
        }
        const waterDecay = currentScene === 'rain' ? 0 : currentScene === 'snow' ? 1 / 6200 : 1 / 3600
        if (waterDecay > 0) {
          const decay = Math.exp(-waterDecay * tickSeconds)
          for (let i = 0; i < pitchWorld.water.length; i++) {
            pitchWorld.water[i] = Math.max(0, pitchWorld.water[i] * decay)
          }
        }
      }

      if (light <= 0.008) {
        if (!idleCleared) {
          ctx.clearRect(0, 0, width, height)
          idleCleared = true
        }
        if (!ambientTrainSignal.active && !ambientLanternSignal.active) {
          cancelSceneFrame(raf)
          idleTimer = worldClock.setTimeout(() => {
            raf = requestSceneFrame(draw)
          }, 220)
        }
        return
      }

      idleCleared = false
      const now = worldClock.now()
      if (now - moonReadAt > 10_000 || now < moonReadAt) {
        moonReadAt = now
        moonLight = moonAt(worldClock.wallNow()).illumination
      }
      const flash = landLightAt(now).level
      recordFootprint(now)
      ctx.clearRect(0, 0, width, height)
      drawTerrain(ctx, width, height, light, time, pitchWorld.wetness, terrainCache, moonLight, flash)
      if (prints.length > 0) {
        prints = prints.filter((print) => now - print.born < PRINT_LIFE_MS && now >= print.born)
        const shine = Math.max(0.08, light) * (0.5 + 0.7 * moonLight)
        drawFootprints(ctx, width, prints, terrainCache, now, currentScene === 'snow', shine)
      }
      drawFrozenSkin(ctx, width, height, Math.max(0.20, light), terrainCache.groundY)
      drawStandingWater(ctx, width, height, Math.max(0.20, light), terrainCache.groundY)
      drawAmbientLantern(ctx, width, height, terrainCache)
    }

    resize()
    window.addEventListener('resize', resize)
    raf = requestSceneFrame(draw)

    return () => {
      cancelSceneFrame(raf)
      worldClock.clearTimeout(idleTimer)
      window.removeEventListener('resize', resize)
      surface.dispose()
    }
  }, [])

  return <canvas className="scene-canvas world-base-canvas" ref={canvasRef} aria-hidden="true" />
}


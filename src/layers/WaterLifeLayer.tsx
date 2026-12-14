import { drawLotus, advanceLotus, type Lotus } from './lotus'
import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import { useEffect, useRef } from 'react'
import type { Scene } from '../types'
import { getPitchAudio, getPitchAudioTransientOutput } from '../audio/pitchAudio'
import { fireflySignal } from '../world/fireflySignal'
import { LIGHTNING_FLASH_EVENT, lightningGroundStrikeSignal } from '../world/lightningSignal'
import {
  pitchWorld,
  stormSignal,
  worldBaseY,
} from '../world/worldState'
import { worldClock } from '../world/worldClock'
import { lakeTopY } from '../world/distantLandscape'
import { lakeSignal, landLightAt } from '../world/landLight'

type WaterLifeTestMode = 'lotus' | 'bubbles' | null

type Props = {
  scene: Scene
  stormActive: boolean
  soundOn: boolean
  moonVisible: boolean
  testMode?: WaterLifeTestMode
}

type Bubble = {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  born: number
  life: number
  phase: number
  trappedFirefly: boolean
  /** Swells toward this radius as it rises toward the viewer. */
  grow?: number
}

/**
 * Something breathes under the lake: a tiny dome swells on the surface, pops,
 * and leaves a flat ring that spreads and fades.
 */
type Pop = {
  x: number
  y: number
  /** Smaller and flatter the further out on the lake. */
  scale: number
  at: number
  size: number
}

const POP_DOME_MS = 340
const POP_RING_MS = 1_500
const TAU = Math.PI * 2

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

function smoothstep(value: number) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

function playWaterGurgle(level = 1) {
  const audioCtx = getPitchAudio()
  if (!audioCtx || audioCtx.state !== 'running') return

  const out = getPitchAudioTransientOutput(audioCtx)
  const now = audioCtx.currentTime
  const duration = 0.82
  const master = audioCtx.createGain()
  const filter = audioCtx.createBiquadFilter()
  const noiseSource = audioCtx.createBufferSource()
  const low = audioCtx.createOscillator()

  // Broad, low filtered turbulence rather than a sequence of pitched "blips".
  // The previous owl experiment taught us that tiny synthetic notes read as UI
  // sounds very quickly; this should sit down inside the rain like real water.
  const buffer = audioCtx.createBuffer(1, Math.ceil(audioCtx.sampleRate * duration), audioCtx.sampleRate)
  const data = buffer.getChannelData(0)
  let brown = 0
  for (let i = 0; i < data.length; i++) {
    brown = brown * 0.965 + (Math.random() * 2 - 1) * 0.035
    const t = i / Math.max(1, data.length - 1)
    const pulse = 0.56 + Math.sin(t * Math.PI * 5.2) * 0.18 + Math.sin(t * Math.PI * 9.4 + 0.7) * 0.09
    data[i] = brown * pulse
  }
  noiseSource.buffer = buffer

  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(310, now)
  filter.frequency.exponentialRampToValueAtTime(185, now + duration)
  filter.Q.value = 0.55

  master.gain.setValueAtTime(0.0001, now)
  master.gain.exponentialRampToValueAtTime(0.018 * level, now + 0.07)
  master.gain.setValueAtTime(0.014 * level, now + 0.32)
  master.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  low.type = 'sine'
  low.frequency.setValueAtTime(67, now)
  low.frequency.exponentialRampToValueAtTime(46, now + 0.72)

  noiseSource.connect(filter)
  low.connect(filter)
  filter.connect(master)
  master.connect(out)

  const cleanup = () => {
    try { noiseSource.disconnect() } catch { /* harmless */ }
    try { low.disconnect() } catch { /* harmless */ }
    try { filter.disconnect() } catch { /* harmless */ }
    try { master.disconnect() } catch { /* harmless */ }
  }
  noiseSource.onended = cleanup

  noiseSource.start(now)
  low.start(now)
  noiseSource.stop(now + duration)
  low.stop(now + duration)
}

export function WaterLifeLayer({ scene, stormActive, soundOn, moonVisible, testMode = null }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sceneRef = useRef(scene)
  const stormRef = useRef(stormActive)
  const soundRef = useRef(soundOn)
  const moonRef = useRef(moonVisible)
  const testRef = useRef(testMode)

  useEffect(() => { sceneRef.current = scene }, [scene])
  useEffect(() => { stormRef.current = stormActive }, [stormActive])
  useEffect(() => { soundRef.current = soundOn }, [soundOn])
  useEffect(() => { moonRef.current = moonVisible }, [moonVisible])
  useEffect(() => { testRef.current = testMode }, [testMode])

  // Water-life test routes should exercise the real standing-water system,
  // not draw a second synthetic surface above the world. Seed a modest amount
  // of real water for the duration of the test, then restore the user's state.
  useEffect(() => {
    if (testMode !== 'lotus') return
    const previousWaterLevel = pitchWorld.waterLevel
    const previousWetness = pitchWorld.wetness
    pitchWorld.waterLevel = Math.max(pitchWorld.waterLevel, 0.16)
    pitchWorld.wetness = Math.max(pitchWorld.wetness, 0.18)
    return () => {
      pitchWorld.waterLevel = previousWaterLevel
      pitchWorld.wetness = previousWetness
    }
  }, [testMode])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let width = 1
    let height = 1
    const surface = createCanvasSurface(canvas, ctx, 1.25)
    let raf = 0
    let idleTimer = 0
    let disposed = false
    let canvasCleared = true
    let previousHadBubbles = false
    let lotusId = 1
    let nextLotusAt = worldClock.now() + 45_000 + Math.random() * 75_000
    let nextBreathAt = worldClock.now() + 8 * 60_000 + Math.random() * 12 * 60_000
    let rainBeganAt = 0
    let lastLightningVersion = lightningGroundStrikeSignal.version
    let testCycleAt = 0
    const lotuses: Lotus[] = []
    const bubbles: Bubble[] = []
    const pops: Pop[] = []
    const gurgles: Array<{ at: number; level: number }> = []

    const resize = () => {
      const previousWidth = width
      width = window.innerWidth
      for (const lotus of lotuses) lotus.x *= width / Math.max(1, previousWidth)
      height = window.innerHeight
      surface.resize(width, height)
    }

    // Lotuses live on the lake: a little cluster floating somewhere across it,
    // smaller and higher the further out they are.
    const spawnLotusCluster = (now: number) => {
      if (lakeSignal.ice > 0.3) return
      const lakeTop = lakeTopY(width, height)
      const depth = worldBaseY(height) - lakeTop
      if (depth < 12) return
      const count = testRef.current === 'lotus' ? 3 : 1 + (Math.random() < 0.36 ? 1 : 0) + (Math.random() < 0.08 ? 1 : 0)
      const center = width * (0.24 + Math.random() * 0.52)
      const v = 0.35 + Math.random() * 0.45
      const spacing = (count === 1 ? 0 : count === 2 ? width * 0.08 : width * 0.1) * (0.6 + v * 0.6)
      for (let i = 0; i < count; i++) {
        const near = Math.min(0.95, v + (Math.random() - 0.5) * 0.2)
        const x = Math.max(width * 0.06, Math.min(width * 0.94, center + (i - (count - 1) / 2) * spacing + (Math.random() - 0.5) * width * 0.02))
        lotuses.push({
          id: lotusId++,
          x,
          waterY: lakeTop + near * depth,
          stemScale: 0.35,
          scale: ((testRef.current === 'lotus' ? 1.04 : 0.98) + Math.random() * 0.3) * (0.5 + near * 0.55),
          hue: Math.floor(Math.random() * 12),
          state: 'shoot',
          stateStarted: now + i * (1_400 + Math.random() * 1_500),
          riseDuration: testRef.current === 'lotus' ? 5_800 + i * 900 : 7_000 + Math.random() * 7_000,
          openDuration: testRef.current === 'lotus' ? 11_000 + i * 1_800 : 20_000 + Math.random() * 22_000,
          closeDuration: 18_000 + Math.random() * 14_000,
          burnSeed: Math.random() * TAU,
        })
      }
      nextLotusAt = now + 14 * 60_000 + Math.random() * 22 * 60_000
    }


    // A breath under the lake: a few bursts of little bubbles at one spot.
    // Now and then one bubble lifts off the water and floats away.
    const spawnBreath = (now: number) => {
      if (lakeSignal.ice > 0.3) return
      const lakeTop = lakeTopY(width, height)
      const depth = worldBaseY(height) - lakeTop
      if (depth < 8) return
      const test = testRef.current === 'bubbles'
      const v = 0.25 + Math.random() * 0.65
      const x = width * (0.12 + Math.random() * 0.76)
      const y = lakeTop + v * depth
      const scale = 0.45 + v * 0.65
      const bursts = 3 + Math.floor(Math.random() * 3)
      let t = now + 400
      for (let b = 0; b < bursts; b++) {
        const count = 2 + Math.floor(Math.random() * 4)
        for (let i = 0; i < count; i++) {
          pops.push({
            x: x + (Math.random() - 0.5) * 16 * scale,
            y: y + (Math.random() - 0.5) * 1.4 * scale,
            scale,
            at: t + i * (90 + Math.random() * 160),
            size: (1.4 + Math.random() * 2) * scale,
          })
        }
        if (b === 0) gurgles.push({ at: t, level: 0.5 })
        else if (b === bursts - 1 && Math.random() < 0.5) gurgles.push({ at: t, level: 0.32 })
        t += 1_600 + Math.random() * 2_600
      }
      if (test || Math.random() < 0.35) {
        bubbles.push({
          x,
          y: y - 1,
          vx: (Math.random() - 0.5) * 5,
          vy: -(6 + Math.random() * 7),
          // Leaves the far water small, then swells to full size as it
          // floats up toward us (the size the old puddle bubbles had).
          radius: 1.6 * scale,
          grow: 3 + Math.random() * 5,
          born: t,
          life: 11_000 + Math.random() * 7_000,
          phase: Math.random() * TAU,
          trappedFirefly: false,
        })
      }
      nextBreathAt = now + 25 * 60_000 + Math.random() * 25 * 60_000
    }

    const playDueGurgles = (now: number) => {
      for (let i = gurgles.length - 1; i >= 0; i--) {
        if (now < gurgles[i].at) continue
        if (soundRef.current && now - gurgles[i].at < 400) playWaterGurgle(gurgles[i].level)
        gurgles.splice(i, 1)
      }
    }

    // How much light is on the water: almost none in the dark, a little under
    // the moon, plenty when lightning, the aurora or dawn lights the land.
    const lakeLight = (now: number) => Math.min(1, (moonRef.current ? 0.16 : 0) + landLightAt(now).level * 0.7 + clamp01(stormSignal.flash) * 0.8)

    const drawPops = (now: number) => {
      if (pops.length === 0) return
      const light = lakeLight(now)
      const base = 0.08 + light * 0.45
      ctx.save()
      ctx.lineWidth = 0.6
      for (const pop of pops) {
        const t = now - pop.at
        if (t < 0) continue
        if (t < POP_DOME_MS) {
          // The dome swells on the surface.
          const r = pop.size * (0.4 + 0.6 * smoothstep(t / POP_DOME_MS))
          ctx.strokeStyle = `rgba(205, 221, 232, ${(base * 0.9).toFixed(4)})`
          ctx.beginPath()
          ctx.ellipse(pop.x, pop.y, r, r * 0.8, 0, Math.PI, TAU)
          ctx.stroke()
          ctx.fillStyle = `rgba(236, 242, 246, ${(base * 0.7).toFixed(4)})`
          ctx.fillRect(pop.x - r * 0.35, pop.y - r * 0.6, 0.6, 0.6)
          continue
        }
        // ...pops, and a flat ring spreads and fades.
        const p = clamp01((t - POP_DOME_MS) / POP_RING_MS)
        const rx = pop.size * (1 + 5 * (1 - Math.pow(1 - p, 2.2)))
        const a = base * 0.75 * Math.pow(1 - p, 1.4)
        if (a < 0.003) continue
        ctx.strokeStyle = `rgba(196, 212, 226, ${a.toFixed(4)})`
        ctx.beginPath()
        ctx.ellipse(pop.x, pop.y, rx, rx * 0.2 * (0.7 + pop.scale * 0.3), 0, 0, TAU)
        ctx.stroke()
      }
      ctx.restore()
    }

    const updatePops = (now: number) => {
      for (let i = pops.length - 1; i >= 0; i--) {
        if (now - pops[i].at > POP_DOME_MS + POP_RING_MS) pops.splice(i, 1)
      }
    }

    const updateLotuses = (now: number, wetWeather: boolean) => {
      for (let i = lotuses.length - 1; i >= 0; i--) {
        if (!advanceLotus(lotuses[i], now, wetWeather)) lotuses.splice(i, 1)
      }
    }

    const processLightning = (now: number) => {
      if (lightningGroundStrikeSignal.version === lastLightningVersion) return
      lastLightningVersion = lightningGroundStrikeSignal.version
      const strikeX = lightningGroundStrikeSignal.x
      const strength = lightningGroundStrikeSignal.strength
      for (const lotus of lotuses) {
        if (lotus.state === 'burning' || lotus.state === 'charred') continue
        const hitRadius = 42 + strength * 42
        if (Math.abs(lotus.x - strikeX) <= hitRadius) {
          lotus.state = 'burning'
          lotus.stateStarted = now
        }
      }
    }

    const updateBubbles = (now: number, dt: number) => {
      const wind = stormSignal.wind
      const scaled = Math.min(0.05, dt / 1000)
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const bubble = bubbles[i]
        if (now < bubble.born) continue
        const age = now - bubble.born
        if (age >= bubble.life || bubble.y < -bubble.radius * 3 || bubble.x < -80 || bubble.x > width + 80) {
          bubbles.splice(i, 1)
          continue
        }
        const maturity = clamp01(age / bubble.life)
        bubble.vx += (wind * 4.8 + Math.sin(now * 0.0006 + bubble.phase) * 1.4) * scaled
        bubble.vy -= 0.52 * scaled
        bubble.x += bubble.vx * scaled
        bubble.y += bubble.vy * scaled

        if (!bubble.trappedFirefly && fireflySignal.count > 0) {
          for (let f = 0; f < fireflySignal.count; f++) {
            const fireflyX = fireflySignal.positions[f * 2]
            const fireflyY = fireflySignal.positions[f * 2 + 1]
            const captureRadius = Math.max(7, bubble.radius + 4)
            if (Math.hypot(fireflyX - bubble.x, fireflyY - bubble.y) > captureRadius) continue
            const id = fireflySignal.ids[f]
            if (!id) continue
            fireflySignal.extinguishRequests[f] = id
            bubble.trappedFirefly = true
            break
          }
        }

        if (bubble.grow !== undefined && bubble.radius < bubble.grow) {
          bubble.radius += (bubble.grow - bubble.radius) * (1 - Math.exp(-dt / 2_400))
        }
        // Mature bubbles become slightly larger as pressure drops while they rise.
        bubble.radius *= 1 + 0.010 * scaled * (0.35 + maturity)
      }
    }

    const drawBubbles = (now: number) => {
      const flash = clamp01(stormSignal.flash)
      for (const bubble of bubbles) {
        if (now < bubble.born) continue
        const age = now - bubble.born
        const lifeT = clamp01(age / bubble.life)
        const fade = smoothstep(Math.min(1, age / 900)) * (1 - smoothstep(Math.max(0, (lifeT - 0.76) / 0.24)))
        const gathered = 0.05 + lifeT * 0.12 + flash * 0.32 + lakeLight(now) * 0.2
        const wobbleX = Math.sin(now * 0.0019 + bubble.phase) * bubble.radius * 0.12
        const x = bubble.x + wobbleX
        const y = bubble.y

        ctx.save()
        ctx.globalAlpha = fade
        ctx.lineWidth = 0.55
        ctx.strokeStyle = `rgba(205, 221, 232, ${gathered})`
        ctx.beginPath()
        ctx.arc(x, y, bubble.radius, 0, TAU)
        ctx.stroke()

        // A tiny moving glint lets lightning/moonlight catch the bubble without
        // turning it into a bright UI-looking circle.
        const glintAlpha = gathered * (0.55 + flash * 0.8)
        ctx.beginPath()
        ctx.arc(x - bubble.radius * 0.32, y - bubble.radius * 0.34, Math.max(0.45, bubble.radius * 0.09), 0, TAU)
        ctx.fillStyle = `rgba(236, 242, 246, ${glintAlpha})`
        ctx.fill()

        if (bubble.trappedFirefly) {
          const pulse = 0.58 + Math.sin(now * 0.006 + bubble.phase) * 0.22
          const glow = ctx.createRadialGradient(x, y, 0, x, y, bubble.radius * 1.5)
          glow.addColorStop(0, `rgba(231, 208, 88, ${0.38 * pulse})`)
          glow.addColorStop(0.28, `rgba(205, 184, 72, ${0.16 * pulse})`)
          glow.addColorStop(1, 'rgba(180, 165, 70, 0)')
          ctx.fillStyle = glow
          ctx.beginPath()
          ctx.arc(x, y, bubble.radius * 1.5, 0, TAU)
          ctx.fill()
          ctx.beginPath()
          ctx.arc(x, y, 1.05, 0, TAU)
          ctx.fillStyle = `rgba(244, 225, 113, ${0.62 * pulse})`
          ctx.fill()
        }
        ctx.restore()
      }
    }

    // A lotus on the lake, and its faint upside-down twin in the water.
    const drawLakeLotus = (lotus: Lotus, now: number, flash: number) => {
      const lineY = lotus.waterY ?? lakeTopY(width, height)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, lineY + 0.5, width, height)
      ctx.clip()
      // Squashed and faint: water reflections are shorter and darker than the flower.
      ctx.translate(0, lineY * 1.7 + 1)
      ctx.scale(1, -0.7)
      ctx.globalAlpha = 0.13 * (1 - lakeSignal.ice * 0.5)
      drawLotus(ctx, lotus, lineY, now, flash)
      ctx.restore()
      drawLotus(ctx, lotus, lineY, now, flash)
    }

    let lastFrame = worldClock.now()
    let nextFrameDue = lastFrame
    const draw = (now: number) => {
      if (disposed) return
      const dt = Math.max(0, Math.min(80, now - lastFrame))
      lastFrame = now
      const test = testRef.current
      const currentScene = sceneRef.current
      const wetWeather = currentScene === 'rain'
        || (stormRef.current && currentScene === 'calm')
        || test === 'lotus'
        || test === 'bubbles'

      if (wetWeather) {
        if (rainBeganAt <= 0) rainBeganAt = now
      } else {
        rainBeganAt = 0
      }

      // A reset/fully drained world must not leave invisible animated actors
      // keeping this layer hot. The persistent water simulation owns whether
      // there is a surface for these events to exist on at all.
      if (test === null && currentScene === 'black') {
        bubbles.length = 0
        pops.length = 0
        gurgles.length = 0
        lotuses.length = 0
      }

      if (test === 'lotus' && now >= testCycleAt && lotuses.length === 0) {
        spawnLotusCluster(now)
        testCycleAt = now + 55_000
      } else if (test === 'bubbles' && now >= testCycleAt && bubbles.length === 0 && pops.length === 0) {
        spawnBreath(now)
        testCycleAt = now + 18_000
      }

      if (wetWeather && test === null) {
        const sustained = rainBeganAt > 0 && now - rainBeganAt >= 38_000
        if (sustained && lotuses.length === 0 && now >= nextLotusAt && currentScene !== 'black') spawnLotusCluster(now)
      }
      if (test === null && currentScene !== 'black' && now >= nextBreathAt && bubbles.length === 0 && pops.length === 0) spawnBreath(now)

      updateLotuses(now, wetWeather)
      updateBubbles(now, dt)
      updatePops(now)
      playDueGurgles(now)
      processLightning(now)

      const hasLotuses = lotuses.length > 0
      const hasBubbles = bubbles.length > 0
      const hasPops = pops.length > 0 || gurgles.length > 0
      const hasLife = hasLotuses || hasBubbles || hasPops

      if (!canvasCleared) {
        // Bubbles can travel across the whole viewport, so they require one full
        // clear while present (and once after they finish). Lotus-only frames do
        // not: repeatedly clearing a multi-megapixel transparent canvas at 60Hz
        // was enough to overwhelm weaker overnight devices when Rain was already
        // animating underneath. Keep lotus cleanup local to the waterline band.
        if (hasBubbles || previousHadBubbles) {
          ctx.clearRect(0, 0, width, height)
        } else {
          // Lotus and surface-bubble frames: just the lake's band.
          const top = Math.max(0, lakeTopY(width, height) - 80)
          const bottom = Math.min(height, worldBaseY(height) + 40)
          ctx.clearRect(0, top, width, Math.max(1, bottom - top))
        }
      }
      canvasCleared = !(hasLotuses || hasBubbles || hasPops)
      const flash = clamp01(stormSignal.flash)
      for (const lotus of lotuses) drawLakeLotus(lotus, now, flash)
      drawPops(now)
      drawBubbles(now)
      previousHadBubbles = hasBubbles

      cancelSceneFrame(raf)
      worldClock.clearTimeout(idleTimer)

      // WaterLife is deliberately low-frequency compared with the weather
      // renderer. Bubble motion still gets a smooth 30fps cadence. Growing,
      // opening, closing, sinking or burning lotuses update at 24fps. A resting
      // bud/open flower only needs 6fps for its sub-pixel sway/light response.
      // With no actors, retain the original 2Hz overnight heartbeat.
      const lotusInMotion = lotuses.some(lotus =>
        lotus.state === 'shoot'
        || lotus.state === 'opening'
        || lotus.state === 'closing'
        || lotus.state === 'sinking'
        || lotus.state === 'burning'
        || lotus.state === 'charred'
      )
      const lightningActive = clamp01(stormSignal.flash) > 0.02
      const delay = hasBubbles || hasPops
        ? 33
        : lotusInMotion || lightningActive
          ? 42
          : hasLotuses || test !== null
            ? 167
            : 500

      nextFrameDue = Math.max(nextFrameDue + delay, worldClock.now())
      const wait = Math.max(0, nextFrameDue - worldClock.now() - 8)
      idleTimer = worldClock.setTimeout(() => {
        // Only discard elapsed time while truly idle. Active bubble physics must
        // receive the full scheduled dt rather than just the final rAF delay.
        if (!hasLife && test === null) lastFrame = worldClock.now()
        raf = requestSceneFrame(draw)
      }, wait)
    }

    const wakeForLightning = () => {
      worldClock.clearTimeout(idleTimer)
      cancelSceneFrame(raf)
      nextFrameDue = worldClock.now()
      raf = requestSceneFrame(draw)
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener(LIGHTNING_FLASH_EVENT, wakeForLightning)
    raf = requestSceneFrame(draw)

    return () => {
      disposed = true
      cancelSceneFrame(raf)
      worldClock.clearTimeout(idleTimer)
      window.removeEventListener('resize', resize)
      surface.dispose()
      window.removeEventListener(LIGHTNING_FLASH_EVENT, wakeForLightning)
      ctx.clearRect(0, 0, width, height)
    }
  }, [])

  return <canvas className="scene-canvas water-life-layer-canvas" ref={canvasRef} aria-hidden="true" />
}

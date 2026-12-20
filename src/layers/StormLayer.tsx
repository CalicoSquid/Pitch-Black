import { seededFrac, clamp01, smoothStep, smoothPulse, fbm2D, distantRidgeY, drawLandSilhouette, lakeTopY } from '../world/distantLandscape'
import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import { useEffect, useRef } from 'react'
import type { Scene } from '../types'
import { loadPitchAudioAsset } from '../audio/audioAssets'
import { setContinuousAudioTarget, getPitchAudio, getPitchAudioOutput, getPitchAudioTransientOutput } from '../audio/pitchAudio'
import { usePitchAudioReadyNonce } from '../audio/usePitchAudioReadyNonce'
import { lightTheLand } from '../world/landLight'
import { knockOutTreeLights, wakeCabinForThunder } from '../world/shoreLife'
import { ambientLanternSignal } from '../world/ambientLifeSignal'
import { publishLightningFlash, publishLightningGroundStrike, publishLightningIgnition } from '../world/lightningSignal'
import {
  ensureWorld,
  pitchWorld,
  saveWorld,
  stormSignal,
  surfaceYAt,
  worldIndexAt,
} from '../world/worldState'
import { realClock, worldClock } from '../world/worldClock'

type StormDensityLayerKind = 'upper' | 'main'

type StormDensityLayer = {
  kind: StormDensityLayerKind
  bodyCanvas: HTMLCanvasElement
  glowCanvas: HTMLCanvasElement
  revealCanvas: HTMLCanvasElement
  renderWidth: number
  renderHeight: number
  phaseX: number
  phaseY: number
  driftX: number
  driftY: number
  entryDelay: number
  entryDuration: number
  exitDuration: number
  retreat: number
}

type BoltPoint = { x: number; y: number }
type BoltPath = { points: BoltPoint[]; alpha: number; width: number }

const UPPER_LAYER_TIMING = { entryDelay: 0, entryDuration: 52000, exitDuration: 13800, retreat: 0.16 } as const
const MAIN_LAYER_TIMING = { entryDelay: 8800, entryDuration: 60000, exitDuration: 16200, retreat: 0.24 } as const

function between(min: number, max: number) {
  return min + Math.random() * (max - min)
}

function createTintedCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/**
 * Generate a low-resolution cloud-density field once, then let browser scaling do the
 * softening at runtime. This avoids per-frame blur or visible geometric construction.
 */
function createStormDensityLayer(
  viewportWidth: number,
  viewportHeight: number,
  kind: StormDensityLayerKind,
): StormDensityLayer {
  const shortLandscape = viewportWidth > viewportHeight * 1.35 && viewportHeight <= 520
  const seed = kind === 'upper' ? 27.4 : 83.2
  const mapWidth = shortLandscape ? 320 : viewportWidth < 700 ? 360 : 460
  const mapHeight = kind === 'upper'
    ? (shortLandscape ? 120 : 170)
    : (shortLandscape ? 145 : 210)
  const density = new Float32Array(mapWidth * mapHeight)

  for (let y = 0; y < mapHeight; y++) {
    const ny = y / (mapHeight - 1)

    for (let x = 0; x < mapWidth; x++) {
      const nx = x / (mapWidth - 1)

      // Build the storm as a continuous ceiling with an irregular, torn lower
      // edge rather than a collection of rounded cloud bodies. Long horizontal
      // wavelengths establish the front; smaller warped noise only breaks up
      // the underside and internal density.
      const broadBase = fbm2D(nx * 0.92 + 3.2, 1.7, seed + 8.4)
      const midBase = fbm2D(nx * 2.45 + 7.8, 4.1, seed + 17.9)
      const fineBase = fbm2D(nx * 5.2 + 1.4, 2.8, seed + 29.6)
      const cloudBase = kind === 'upper'
        ? 0.49 + broadBase * 0.115 + midBase * 0.050 + fineBase * 0.016
        : 0.665 + broadBase * 0.105 + midBase * 0.064 + fineBase * 0.020

      const warpX = fbm2D(nx * 1.35 + 5.1, ny * 1.05 + 2.2, seed + 41.3) * 0.095
      const warpY = fbm2D(nx * 1.05 + 8.4, ny * 1.55 + 0.9, seed + 53.7) * 0.070
      const interior = fbm2D((nx + warpX) * 1.55 + 2.0, (ny + warpY) * 1.15 + 5.5, seed + 67.2)
      const medium = fbm2D((nx - warpX * 0.45) * 3.6 + 6.3, (ny + warpY) * 2.8 + 1.8, seed + 79.9)
      const detail = fbm2D(nx * 7.8 + 1.1, ny * 5.9 + 8.2, seed + 96.4)

      const signedDepth = cloudBase - ny
      const ceilingMass = smoothStep(clamp01((signedDepth + (kind === 'upper' ? 0.17 : 0.20)) / (kind === 'upper' ? 0.25 : 0.29)))
      const internalVariation = clamp01(0.82 + interior * 0.22 + medium * 0.11 + detail * 0.035)

      // Wisps extend below the main deck only where the noise supports them;
      // this makes the base fray and dissolve instead of forming scallops.
      const undersideBand = 1 - smoothStep(clamp01(Math.abs(ny - cloudBase) / (kind === 'upper' ? 0.22 : 0.25)))
      const wispNoise = clamp01((fbm2D(nx * 2.15 + 9.1, ny * 4.15 + 3.7, seed + 121.8) + 0.30) * 1.18)
      const hangingNoise = clamp01((fbm2D(nx * 4.9 + 2.7, ny * 2.25 + 6.8, seed + 143.6) + 0.22) * 1.10)
      const belowBase = smoothStep(clamp01((ny - cloudBase + 0.025) / 0.17))
      const wisps = undersideBand * belowBase * wispNoise * hangingNoise * (kind === 'upper' ? 0.22 : 0.34)

      // Sparse broad thinning keeps the cloud deck alive without punching round
      // holes into it. The storm remains one coherent moving atmospheric mass.
      const thinning = fbm2D(nx * 1.18 + 11.3, ny * 0.86 + 1.5, seed + 171.2)
      const openness = 0.90 + thinning * 0.11
      let localDensity = ceilingMass * internalVariation * openness + wisps
      localDensity = clamp01(localDensity)
      localDensity = smoothStep(localDensity)

      density[y * mapWidth + x] = localDensity
    }
  }

  const bodyCanvas = createTintedCanvas(mapWidth, mapHeight)
  const glowCanvas = createTintedCanvas(mapWidth, mapHeight)
  const revealCanvas = createTintedCanvas(mapWidth, mapHeight)
  const bodyCtx = bodyCanvas.getContext('2d')!
  const glowCtx = glowCanvas.getContext('2d')!
  const revealCtx = revealCanvas.getContext('2d')!
  const bodyImage = bodyCtx.createImageData(mapWidth, mapHeight)
  const glowImage = glowCtx.createImageData(mapWidth, mapHeight)
  const revealImage = revealCtx.createImageData(mapWidth, mapHeight)
  const bodyPixels = bodyImage.data
  const glowPixels = glowImage.data
  const revealPixels = revealImage.data

  for (let y = 0; y < mapHeight; y++) {
    const ny = y / (mapHeight - 1)
    for (let x = 0; x < mapWidth; x++) {
      const i = y * mapWidth + x
      const d = density[i]
      const below = y < mapHeight - 1 ? density[i + mapWidth] : 0
      const below2 = y < mapHeight - 2 ? density[i + mapWidth * 2] : 0
      const above = y > 0 ? density[i - mapWidth] : d
      const edge = clamp01((d - below) * 2.4)
      const internal = clamp01((d - above) * 1.9)
      const lowerMask = smoothPulse(0.14, 0.30, 0.88, 1.00, ny)
      const moonBias = 0.70 + 0.30 * (1 - Math.abs((x / (mapWidth - 1)) - 0.5) * 2)
      const wispMask = smoothPulse(0.22, 0.42, 0.86, 0.98, ny)

      const bodyAlpha = Math.round(Math.pow(d, 1.15) * (kind === 'upper' ? 150 : 181))
      const glowAlpha = Math.round(clamp01(edge * 0.78 + (d - below2) * 0.22) * lowerMask * moonBias * (kind === 'upper' ? 19 : 29))
      const revealAlpha = Math.round(clamp01(d * 0.40 + edge * 1.02 + internal * 0.58 + wispMask * d * 0.16) * (kind === 'upper' ? 118 : 158))
      const softFold = Math.round(clamp01(internal * 0.60 + d * 0.14) * (kind === 'upper' ? 24 : 34))

      const bi = i * 4
      bodyPixels[bi] = kind === 'upper' ? 5 : 3
      bodyPixels[bi + 1] = kind === 'upper' ? 6 : 4
      bodyPixels[bi + 2] = kind === 'upper' ? 8 : 6
      bodyPixels[bi + 3] = bodyAlpha

      glowPixels[bi] = 130
      glowPixels[bi + 1] = 138
      glowPixels[bi + 2] = 146
      glowPixels[bi + 3] = glowAlpha

      revealPixels[bi] = 112 + softFold
      revealPixels[bi + 1] = 120 + softFold
      revealPixels[bi + 2] = 128 + softFold
      revealPixels[bi + 3] = revealAlpha
    }
  }

  bodyCtx.putImageData(bodyImage, 0, 0)
  glowCtx.putImageData(glowImage, 0, 0)
  revealCtx.putImageData(revealImage, 0, 0)

  return {
    kind,
    bodyCanvas,
    glowCanvas,
    revealCanvas,
    renderWidth: Math.round(viewportWidth * (kind === 'upper' ? 1.24 : 1.16)),
    renderHeight: Math.round(viewportHeight * (kind === 'upper'
      ? (shortLandscape ? 0.45 : 0.61)
      : (shortLandscape ? 0.52 : 0.72))),
    phaseX: seededFrac(seed + 131.7) * Math.PI * 2,
    phaseY: seededFrac(seed + 211.9) * Math.PI * 2,
    driftX: viewportWidth * (kind === 'upper' ? 0.022 : 0.032),
    driftY: viewportHeight * (kind === 'upper' ? 0.012 : 0.018),
    entryDelay: kind === 'upper' ? UPPER_LAYER_TIMING.entryDelay : MAIN_LAYER_TIMING.entryDelay,
    entryDuration: kind === 'upper' ? UPPER_LAYER_TIMING.entryDuration : MAIN_LAYER_TIMING.entryDuration,
    exitDuration: kind === 'upper' ? UPPER_LAYER_TIMING.exitDuration : MAIN_LAYER_TIMING.exitDuration,
    retreat: kind === 'upper' ? UPPER_LAYER_TIMING.retreat : MAIN_LAYER_TIMING.retreat,
  }
}

export function StormLayer({
  active,
  scene,
  soundOn,
  groundStrikeChance = 0.42,
  forceFirstGroundStrikeAfterMs,
  depthRevealEventId = 0,
  dryStrike = null,
}: {
  active: boolean
  scene: Scene
  soundOn: boolean
  groundStrikeChance?: number
  forceFirstGroundStrikeAfterMs?: number
  depthRevealEventId?: number
  /** One lightning strike out of a clearing (or empty) sky, at x (share of the width). */
  dryStrike?: { id: number; x: number } | null
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activeRef = useRef(active)
  const sceneRef = useRef(scene)
  const audioReadyNonce = usePitchAudioReadyNonce()
  const soundOnRef = useRef(soundOn)
  const groundStrikeChanceRef = useRef(groundStrikeChance)
  const forceFirstGroundStrikeAfterMsRef = useRef(forceFirstGroundStrikeAfterMs)
  const depthRevealEventIdRef = useRef(depthRevealEventId)
  const dryStrikeRef = useRef(dryStrike)
  const rumbleRef = useRef<{
    ctx: AudioContext
    deepGain: GainNode
    textureGain: GainNode
    deepFilter: BiquadFilterNode
    textureFilter: BiquadFilterNode
    deepSource: AudioBufferSourceNode
    textureSource: AudioBufferSourceNode
  } | null>(null)
  const thunderAssetsRef = useRef<{
    ctx: AudioContext
    distant: AudioBuffer
    close: AudioBuffer
  } | null>(null)

  useEffect(() => {
    activeRef.current = active
  }, [active])

  useEffect(() => {
    sceneRef.current = scene
  }, [scene])

  useEffect(() => {
    soundOnRef.current = soundOn
  }, [soundOn])

  useEffect(() => {
    groundStrikeChanceRef.current = Math.max(0, Math.min(1, groundStrikeChance))
  }, [groundStrikeChance])

  useEffect(() => {
    forceFirstGroundStrikeAfterMsRef.current = forceFirstGroundStrikeAfterMs
  }, [forceFirstGroundStrikeAfterMs])

  useEffect(() => {
    depthRevealEventIdRef.current = depthRevealEventId
  }, [depthRevealEventId])

  useEffect(() => {
    dryStrikeRef.current = dryStrike
  }, [dryStrike])

  useEffect(() => {
    if (!active || !soundOn) {
      const current = rumbleRef.current
      if (current) {
        current.deepGain.gain.setTargetAtTime(0, current.ctx.currentTime, 1.8)
        current.textureGain.gain.setTargetAtTime(0, current.ctx.currentTime, 1.4)
        realClock.setTimeout(() => {
          try { current.deepSource.stop() } catch { /* already stopped */ }
          try { current.textureSource.stop() } catch { /* already stopped */ }
          try { current.deepSource.disconnect() } catch { /* harmless */ }
          try { current.textureSource.disconnect() } catch { /* harmless */ }
          try { current.deepFilter.disconnect() } catch { /* harmless */ }
          try { current.textureFilter.disconnect() } catch { /* harmless */ }
          try { current.deepGain.disconnect() } catch { /* harmless */ }
          try { current.textureGain.disconnect() } catch { /* harmless */ }
          if (rumbleRef.current === current) rumbleRef.current = null
        }, 4600)
      }
      return
    }

    const audioCtx = getPitchAudio()
    if (!audioCtx) return

    const seconds = 6
    const deepBuffer = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * seconds), audioCtx.sampleRate)
    const deepData = deepBuffer.getChannelData(0)
    let deepLow = 0
    let deepSlow = 0
    for (let i = 0; i < deepData.length; i++) {
      const white = Math.random() * 2 - 1
      deepLow = deepLow * 0.994 + white * 0.006
      deepSlow = deepSlow * 0.9992 + deepLow * 0.0008
      deepData[i] = deepLow * 0.64 + deepSlow * 0.50
    }

    const textureBuffer = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * seconds), audioCtx.sampleRate)
    const textureData = textureBuffer.getChannelData(0)
    let textureLow = 0
    for (let i = 0; i < textureData.length; i++) {
      const white = Math.random() * 2 - 1
      textureLow = textureLow * 0.978 + white * 0.022
      const secondsAtSample = i / audioCtx.sampleRate
      const swell = 0.72 + Math.sin(secondsAtSample * 1.7) * 0.12 + Math.sin(secondsAtSample * 0.63 + 1.4) * 0.10
      textureData[i] = textureLow * swell * 0.52
    }

    const deepSource = audioCtx.createBufferSource()
    const deepFilter = audioCtx.createBiquadFilter()
    const deepGain = audioCtx.createGain()
    deepSource.buffer = deepBuffer
    deepSource.loop = true
    deepFilter.type = 'lowpass'
    deepFilter.frequency.value = 145
    deepFilter.Q.value = 0.42
    deepGain.gain.value = 0
    deepSource.connect(deepFilter).connect(deepGain).connect(getPitchAudioOutput(audioCtx))

    const textureSource = audioCtx.createBufferSource()
    const textureFilter = audioCtx.createBiquadFilter()
    const textureGain = audioCtx.createGain()
    textureSource.buffer = textureBuffer
    textureSource.loop = true
    textureFilter.type = 'lowpass'
    textureFilter.frequency.value = 420
    textureFilter.Q.value = 0.30
    textureGain.gain.value = 0
    textureSource.connect(textureFilter).connect(textureGain).connect(getPitchAudioOutput(audioCtx))

    deepSource.start()
    textureSource.start(audioCtx.currentTime + 0.37)
    deepGain.gain.setTargetAtTime(0.019, audioCtx.currentTime, 3.1)
    textureGain.gain.setTargetAtTime(0.0045, audioCtx.currentTime, 3.5)
    rumbleRef.current = { ctx: audioCtx, deepGain, textureGain, deepFilter, textureFilter, deepSource, textureSource }

    return () => {
      deepGain.gain.setTargetAtTime(0, audioCtx.currentTime, 1.4)
      textureGain.gain.setTargetAtTime(0, audioCtx.currentTime, 1.2)
      realClock.setTimeout(() => {
        try { deepSource.stop() } catch { /* already stopped */ }
        try { textureSource.stop() } catch { /* already stopped */ }
        try { deepSource.disconnect() } catch { /* harmless */ }
        try { textureSource.disconnect() } catch { /* harmless */ }
        try { deepFilter.disconnect() } catch { /* harmless */ }
        try { textureFilter.disconnect() } catch { /* harmless */ }
        try { deepGain.disconnect() } catch { /* harmless */ }
        try { textureGain.disconnect() } catch { /* harmless */ }
      }, 3600)
      if (rumbleRef.current?.deepSource === deepSource) rumbleRef.current = null
    }
  }, [active, soundOn, audioReadyNonce])

  useEffect(() => {
    if (!active || !soundOn) return

    const audioCtx = getPitchAudio()
    if (!audioCtx) return

    let cancelled = false
    void Promise.all([
      loadPitchAudioAsset(audioCtx, 'thunder-distant.mp3'),
      loadPitchAudioAsset(audioCtx, 'thunder-close.mp3'),
    ]).then(([distant, close]) => {
      if (!cancelled) thunderAssetsRef.current = { ctx: audioCtx, distant, close }
    }).catch(() => {
      // Storm remains visually functional if a real-audio asset fails to load.
    })

    return () => {
      cancelled = true
      thunderAssetsRef.current = null
    }
  }, [active, soundOn, audioReadyNonce])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    const surface = createCanvasSurface(canvas, ctx, 1.25)
    const thunderTest = import.meta.env.DEV
      ? new URLSearchParams(window.location.search).get('thunder')
      : null
    const strikeParams = new URLSearchParams(window.location.search)
    const strikeNearWalkerTest = strikeParams.get('test') === 'lantern' && strikeParams.get('reaction') === 'strike'
    let raf = 0
    let idleTimer = 0
    let last = worldClock.now()
    let lastCloudFrame = 0
    let stormMix = activeRef.current ? 1 : 0
    let wasActive = activeRef.current
    const initialPhaseTime = worldClock.now()
    let activationTime = activeRef.current ? initialPhaseTime - 70000 : initialPhaseTime
    let deactivationTime = activeRef.current ? Number.NEGATIVE_INFINITY : initialPhaseTime
    let gust = 0
    let gustTarget = 0
    let nextGust = worldClock.now() + 3600
    let nextStrike = worldClock.now() + 5200 + Math.random() * 7600
    let forcedGroundStrikeDone = false
    let queuedStrikeBurst = 0
    let nextDistantThunder = worldClock.now() + 6200 + Math.random() * 6200
    let flashStarted = -1
    let flashPower = 0
    let depthRevealStarted = -1
    let depthRevealPower = 0
    let forcedVisualUntil = -1
    let nextNaturalDepthReveal = worldClock.now() + between(42_000, 88_000)
    let lastDepthRevealEventId = depthRevealEventIdRef.current
    let lastDryStrikeId = dryStrikeRef.current?.id ?? 0
    let boltUntil = -1
    let boltPaths: BoltPath[] = []
    // Far strikes (on the range, or inside the cloud) are hidden by the land;
    // a ground strike is close, on our side of the lake, and drawn in front.
    let boltBehindLand = false
    let canvasCleared = false
    let deepIdle = !activeRef.current && stormMix < 0.08
    let lastRumbleUpdate = 0
    let lastDeepRumbleTarget = Number.NaN
    let lastTextureRumbleTarget = Number.NaN
    let upperLayer: StormDensityLayer | null = null
    let mainLayer: StormDensityLayer | null = null

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      surface.resize(width, height)
      ensureWorld(width, height)
      upperLayer = createStormDensityLayer(width, height, 'upper')
      mainLayer = createStormDensityLayer(width, height, 'main')
    }

    let lastThunderPlayedAt = Number.NEGATIVE_INFINITY

    const getThunderAssets = (audioCtx: AudioContext) => {
      const current = thunderAssetsRef.current
      if (current?.ctx === audioCtx) return current
      return null
    }

    const playRealThunder = (
      audioCtx: AudioContext,
      buffer: AudioBuffer,
      delay: number,
      gainValue: number,
      rate: number,
      cutoff: number,
    ) => {
      const source = audioCtx.createBufferSource()
      const lowpass = audioCtx.createBiquadFilter()
      const gain = audioCtx.createGain()
      const startTime = audioCtx.currentTime + delay

      // Snow swallows thunder: duller, softer, a little slower.
      const muffled = sceneRef.current === 'snow'
      const level = muffled ? gainValue * 0.78 : gainValue
      const speed = muffled ? rate * 0.965 : rate
      source.buffer = buffer
      source.playbackRate.value = speed
      lowpass.type = 'lowpass'
      lowpass.frequency.value = muffled ? cutoff * 0.42 : cutoff
      lowpass.Q.value = 0.22

      gain.gain.setValueAtTime(0.0001, startTime)
      gain.gain.linearRampToValueAtTime(level, startTime + 0.08)
      const tailStart = startTime + Math.max(0.5, buffer.duration / Math.max(0.1, speed) - 0.55)
      gain.gain.setValueAtTime(level, tailStart)
      gain.gain.linearRampToValueAtTime(0.0001, tailStart + 0.50)

      source.connect(lowpass).connect(gain).connect(getPitchAudioTransientOutput(audioCtx))
      source.onended = () => {
        try { source.disconnect() } catch { /* harmless */ }
        try { lowpass.disconnect() } catch { /* harmless */ }
        try { gain.disconnect() } catch { /* harmless */ }
      }
      source.start(startTime)
      lastThunderPlayedAt = worldClock.now()
    }

    const thunder = (strength: number) => {
      if (!soundOnRef.current) return
      const audioCtx = getPitchAudio()
      if (!audioCtx) return
      const assets = getThunderAssets(audioCtx)
      if (!assets) return

      // The visual strike's strength is its apparent proximity. Small/thin bolts
      // now produce clearly quieter, later, duller thunder; large nearby bolts are
      // louder and arrive quickly. This gives the eye and ear one shared distance cue.
      const proximity = clamp01((strength - 0.40) / 0.60)
      const presence = Math.pow(proximity, 1.55)
      const useClose = thunderTest === 'close'
        || (thunderTest !== 'distant' && proximity > 0.80 && Math.random() < 0.62)
      const buffer = useClose ? assets.close : assets.distant
      const delay = thunderTest === 'close'
        ? 0.08 + Math.random() * 0.10
        : 0.16 + (1 - proximity) * 1.55 + Math.random() * 0.22
      const gainValue = useClose
        ? 0.070 + presence * 0.050
        : 0.026 + presence * 0.084
      const rate = useClose
        ? 0.955 + proximity * 0.035 + Math.random() * 0.018
        : 0.905 + proximity * 0.075 + Math.random() * 0.045
      const cutoff = useClose
        ? 2350 + proximity * 1550 + Math.random() * 280
        : 1050 + proximity * 1500 + Math.random() * 260

      playRealThunder(audioCtx, buffer, delay, gainValue, rate, cutoff)
    }

    const distantThunder = (ambientOnly = false, strikeStrength?: number) => {
      if (!soundOnRef.current) return
      if (ambientOnly && worldClock.now() - lastThunderPlayedAt < 11_500) return

      const audioCtx = getPitchAudio()
      if (!audioCtx) return
      const assets = getThunderAssets(audioCtx)
      if (!assets) return

      const strength = strikeStrength ?? (0.42 + Math.random() * 0.28)
      const proximity = clamp01((strength - 0.34) / 0.66)
      const presence = Math.pow(proximity, 1.45)
      playRealThunder(
        audioCtx,
        assets.distant,
        ambientOnly ? 0.55 + Math.random() * 1.10 : 0.35 + (1 - proximity) * 1.35 + Math.random() * 0.32,
        ambientOnly ? 0.036 + presence * 0.032 : 0.024 + presence * 0.076,
        0.90 + proximity * 0.07 + Math.random() * 0.035,
        900 + proximity * 1350 + Math.random() * 240,
      )
    }

    const strikeWorld = (x: number, strength: number) => {
      const idx = worldIndexAt(x, width)
      const strikeScene = sceneRef.current
      if (strikeScene === 'black') return

      if (strikeScene === 'snow') {
        // A direct hit should read as an event, not a tiny dent. It punches a
        // broad bowl through the snow, flashes some melt-water into existence,
        // and leaves enough heat/char for EmberScene to preserve the aftermath.
        for (let offset = -12; offset <= 12; offset++) {
          const i = idx + offset
          if (i <= 1 || i >= pitchWorld.drifts.length - 2) continue
          const falloff = Math.max(0, 1 - Math.abs(offset) / 13)
          const crater = Math.pow(falloff, 1.55)
          const melted = Math.min(pitchWorld.drifts[i], (18 + strength * 14) * crater)
          pitchWorld.drifts[i] = Math.max(0, pitchWorld.drifts[i] - melted)
          pitchWorld.water[i] = Math.min(11, pitchWorld.water[i] + melted * 0.10)
        }
        pitchWorld.waterLevel = Math.max(0, pitchWorld.waterLevel - 0.010 * strength)

        for (let offset = -7; offset <= 7; offset++) {
          const i = idx + offset
          if (i <= 1 || i >= pitchWorld.ember.length - 2) continue
          const falloff = Math.max(0, 1 - Math.abs(offset) / 8)
          const heat = Math.pow(falloff, 1.18)
          pitchWorld.ember[i] = Math.max(pitchWorld.ember[i], (1.02 + strength * 0.28) * heat)
          pitchWorld.char[i] = Math.max(pitchWorld.char[i], (0.18 + strength * 0.52) * heat)
        }
      } else if (strikeScene === 'rain') {
        for (let offset = -10; offset <= 10; offset++) {
          const i = idx + offset
          if (i <= 1 || i >= pitchWorld.water.length - 2) continue
          const falloff = Math.max(0, 1 - Math.abs(offset) / 11)
          const boil = Math.pow(falloff, 1.35)
          const evaporated = Math.min(pitchWorld.water[i], (1.20 + strength * 0.85) * boil)
          pitchWorld.water[i] = Math.max(0, pitchWorld.water[i] - evaporated)
        }
        pitchWorld.waterLevel = Math.max(0, pitchWorld.waterLevel - 0.018 * strength)

        // A direct strike can briefly ignite the wet ground, but the shared
        // water/ice plane stays visually intact; steam carries the heat response.
        for (let offset = -6; offset <= 6; offset++) {
          const i = idx + offset
          if (i <= 1 || i >= pitchWorld.ember.length - 2) continue
          const falloff = Math.max(0, 1 - Math.abs(offset) / 7)
          const heat = Math.pow(falloff, 1.28)
          pitchWorld.ember[i] = Math.max(pitchWorld.ember[i], (0.88 + strength * 0.24) * heat)
          pitchWorld.char[i] = Math.max(pitchWorld.char[i], (0.10 + strength * 0.24) * heat)
        }
      } else if (strikeScene === 'calm') {
        // A dry strike, out of a clearing sky: nothing here to put it out, so
        // the fire it lights is free to take hold and burn for a while.
        for (let offset = -8; offset <= 8; offset++) {
          const i = idx + offset
          if (i <= 1 || i >= pitchWorld.ember.length - 2) continue
          const falloff = Math.max(0, 1 - Math.abs(offset) / 9)
          const heat = Math.pow(falloff, 1.2)
          pitchWorld.water[i] = Math.max(0, pitchWorld.water[i] - (0.9 + strength * 0.6) * heat)
          pitchWorld.ember[i] = Math.max(pitchWorld.ember[i], (0.95 + strength * 0.25) * heat)
          pitchWorld.char[i] = Math.max(pitchWorld.char[i], (0.14 + strength * 0.30) * heat)
        }
      } else if (strikeScene === 'ember') {
        for (let offset = -3; offset <= 3; offset++) {
          const i = idx + offset
          if (i <= 1 || i >= pitchWorld.ember.length - 2) continue
          const falloff = Math.max(0, 1 - Math.abs(offset) / 4)
          pitchWorld.ember[i] = Math.max(pitchWorld.ember[i], (0.70 + strength * 0.18) * falloff)
          pitchWorld.char[i] = Math.max(pitchWorld.char[i], 0.08 * falloff)
        }
      }

      publishLightningGroundStrike(idx, x, strength, strikeScene)
      if (strikeScene === 'snow' || strikeScene === 'rain' || strikeScene === 'calm') {
        // This is the stronger semantic event: the strike has actually seeded
        // the persistent ember field, rather than merely touching terrain.
        publishLightningIgnition(idx, x, strength, strikeScene)
      }
      saveWorld()
    }

    const triggerDepthReveal = (time: number, ambient = false) => {
      depthRevealStarted = time
      depthRevealPower = ambient ? 0.82 + Math.random() * 0.16 : 0.72 + Math.random() * 0.22
      // The land layer draws the reveal, so every light shows the same place.
      lightTheLand('lightning', depthRevealPower)

      if (!ambient) return

      // Alive can reveal the landscape with lightning beyond the visible frame.
      // Give the horizon a brief exposure without inventing an on-screen bolt.
      flashStarted = time
      flashPower = 0.74 + Math.random() * 0.14
      publishLightningFlash()
      forcedVisualUntil = time + 520
      if (soundOnRef.current) distantThunder(true)
    }

    const strike = (time: number, forcedX?: number) => {
      let targetX = forcedX ?? width * (0.14 + Math.random() * 0.72)
      const forcedDelay = forceFirstGroundStrikeAfterMsRef.current
      const forceGroundNow = !forcedGroundStrikeDone
        && typeof forcedDelay === 'number'
        && forcedDelay >= 0
        && time - activationTime >= forcedDelay
      // ?test=lantern&reaction=strike: the forced strike lands just ahead of the walker.
      if (forceGroundNow && strikeNearWalkerTest && ambientLanternSignal.active) {
        targetX = Math.max(width * 0.04, Math.min(width * 0.96, ambientLanternSignal.x + ambientLanternSignal.direction * width * 0.1))
      }
      const suppressNaturalGroundBeforeForced = typeof forcedDelay === 'number' && forcedDelay >= 0 && !forcedGroundStrikeDone
      const grounded = thunderTest === 'close' || forcedX !== undefined
        ? true
        : forceGroundNow
          ? true
          : suppressNaturalGroundBeforeForced
            ? false
            : Math.random() < groundStrikeChanceRef.current
      if (forceGroundNow) forcedGroundStrikeDone = true
      // Most strikes that miss our ground hit the far range and vanish behind
      // its ridge; the rest stay up in the cloud.
      const onRange = !grounded && Math.random() < 0.6
      const targetY = grounded
        ? surfaceYAt(targetX, width, height)
        : onRange
          ? distantRidgeY(targetX, width, height, 'far') + height * 0.02
          : height * between(0.28, 0.5)
      boltBehindLand = !grounded
      const strength = 0.40 + Math.random() * 0.60
      // A big strike close by can wake the cabin on the far shore.
      if (grounded && (strength > 0.82 || thunderTest === 'close')) wakeCabinForThunder(worldClock.now(), thunderTest === 'close')
      // A big strike nearby knocks out the Christmas tree's lights for a moment.
      if (grounded && (strength > 0.7 || thunderTest === 'close')) knockOutTreeLights(worldClock.now())
      const startX = targetX + (Math.random() - 0.5) * width * 0.16
      const segments = 9

      const main: BoltPoint[] = [{ x: startX, y: -12 }]
      for (let i = 1; i < segments; i++) {
        const t = i / segments
        main.push({
          x: startX * (1 - t) + targetX * t + (Math.random() - 0.5) * 34 * (1 - t),
          y: targetY * t,
        })
      }
      main.push({ x: targetX, y: targetY })

      boltPaths = [{ points: main, alpha: 0.30 + strength * 0.26, width: 0.36 + strength * 0.62 }]
      const forkCount = Math.random() < 0.78 ? 1 + (Math.random() < 0.38 ? 1 : 0) + (Math.random() < 0.16 ? 1 : 0) : 0
      for (let branch = 0; branch < forkCount; branch++) {
        const originIndex = 2 + Math.floor(Math.random() * Math.max(1, main.length - 5))
        const origin = main[originIndex]
        const branchPoints: BoltPoint[] = [{ x: origin.x, y: origin.y }]
        const branchSegments = 2 + Math.floor(Math.random() * 3)
        let bx = origin.x
        let by = origin.y
        for (let i = 0; i < branchSegments; i++) {
          const step = 12 + Math.random() * 28
          bx += (Math.random() > 0.5 ? 1 : -1) * step
          by += (targetY - origin.y) * (0.11 + Math.random() * 0.14)
          branchPoints.push({ x: bx, y: Math.min(targetY - 10, by) })
        }
        boltPaths.push({
          points: branchPoints,
          alpha: (0.20 + Math.random() * 0.13) * (0.72 + strength * 0.34),
          width: (0.25 + Math.random() * 0.16) * (0.78 + strength * 0.40),
        })
      }

      flashStarted = time
      flashPower = 0.70 + strength * 0.38
      publishLightningFlash()
      boltUntil = time + 210
      // Only an occasional strong strike exposes the hidden landscape. The
      // cooldown prevents a burst of lightning from repeating the trick.
      if (time >= nextNaturalDepthReveal && strength > 0.8 && Math.random() < 0.3) {
        triggerDepthReveal(time)
        nextNaturalDepthReveal = time + between(60_000, 120_000)
      } else if (grounded) {
        // A strike this close lights the land around it for an instant: a
        // faint glimpse, not the full reveal.
        lightTheLand('lightning', 0.22 + strength * 0.16)
      }
      if (grounded) {
        strikeWorld(targetX, strength)
        thunder(strength)
      } else {
        distantThunder(false, strength)
      }
    }

    const getLayerPresence = (layer: StormDensityLayer, time: number) => {
      if (activeRef.current) {
        const progress = clamp01((time - activationTime - layer.entryDelay) / layer.entryDuration)
        return smoothStep(progress)
      }

      const entryAtDeactivation = smoothStep(clamp01(
        (deactivationTime - activationTime - layer.entryDelay) / layer.entryDuration,
      ))
      const exitProgress = clamp01((time - deactivationTime) / layer.exitDuration)
      return entryAtDeactivation * (1 - smoothStep(exitProgress))
    }

    const getCloudCoverage = (time: number) => {
      const upper = upperLayer ? getLayerPresence(upperLayer, time) : 0
      const main = mainLayer ? getLayerPresence(mainLayer, time) : 0
      return clamp01(upper * 0.34 + main * 0.66)
    }

    const drawDensityLayer = (layer: StormDensityLayer, time: number, flash: number) => {
      const presence = getLayerPresence(layer, time)
      if (presence < 0.001) return

      const settled = Math.pow(presence, 0.86)
      const x = (width - layer.renderWidth) * 0.5
        + Math.sin(time * (layer.kind === 'upper' ? 0.000007 : 0.000010) + layer.phaseX) * layer.driftX
      const y = -layer.renderHeight * layer.retreat * (1 - settled)
        + Math.sin(time * (layer.kind === 'upper' ? 0.000006 : 0.000009) + layer.phaseY) * layer.driftY

      ctx.globalAlpha = 0.28 + settled * (layer.kind === 'upper' ? 0.64 : 0.80)
      ctx.drawImage(layer.bodyCanvas, x, y, layer.renderWidth, layer.renderHeight)

      ctx.globalAlpha = settled * (layer.kind === 'upper' ? 0.68 : 0.84)
      ctx.drawImage(layer.glowCanvas, x, y, layer.renderWidth, layer.renderHeight)

      if (flash > 0) {
        ctx.globalAlpha = flash * settled * (layer.kind === 'upper' ? 0.90 : 1.00)
        ctx.drawImage(layer.revealCanvas, x, y, layer.renderWidth, layer.renderHeight)
      }
    }

    const draw = (time: number) => {
      raf = requestSceneFrame(draw)

      const dt = Math.min(50, time - last)
      last = time

      const target = activeRef.current ? 1 : 0
      const tau = target > stormMix ? 2700 : 2200
      const blend = 1 - Math.exp(-dt / tau)
      stormMix += (target - stormMix) * blend

      const requestedDryStrike = dryStrikeRef.current
      if (requestedDryStrike && requestedDryStrike.id !== lastDryStrikeId) {
        lastDryStrikeId = requestedDryStrike.id
        // Out of a clearing sky there is no cloud to hold the light: show the
        // flash and the bolt on their own for a moment.
        strike(time, width * Math.max(0.06, Math.min(0.94, requestedDryStrike.x)))
        forcedVisualUntil = time + 520
      }

      const requestedDepthReveal = depthRevealEventIdRef.current
      if (requestedDepthReveal !== lastDepthRevealEventId) {
        lastDepthRevealEventId = requestedDepthReveal
        if (requestedDepthReveal > 0) triggerDepthReveal(time, true)
      }

      // When Storm is completely absent, there is no reason to run gust/cloud
      // bookkeeping at display refresh rate. Keep a lightweight heartbeat so a
      // prop/event wakes immediately while the inactive overlay is essentially free.
      const revealFinished = depthRevealStarted < 0 || time - depthRevealStarted > 460
      const fullyIdle = !activeRef.current && stormMix < 0.002 && time > boltUntil && revealFinished
      if (fullyIdle) {
        if (!canvasCleared) {
          // A lone strike out of a clear sky leaves its last frame behind otherwise.
          ctx.clearRect(0, 0, width, height)
          canvasCleared = true
        }
        stormSignal.mix = 0
        stormSignal.wind = 0
        stormSignal.flash = 0
        pitchWorld.cloudCover += (0.12 - pitchWorld.cloudCover) * 0.18
        cancelSceneFrame(raf)
        idleTimer = worldClock.setTimeout(() => {
          raf = requestSceneFrame(draw)
        }, 180)
        return
      }

      if (activeRef.current && !wasActive) {
        activationTime = time
        deactivationTime = Number.NEGATIVE_INFINITY
        if (deepIdle) {
          nextStrike = time + 5200 + Math.random() * 7600
          queuedStrikeBurst = 0
          nextDistantThunder = time + 6200 + Math.random() * 6200
          deepIdle = false
        }
      } else if (!activeRef.current && wasActive) {
        deactivationTime = time
      }
      wasActive = activeRef.current

      if (time > nextGust) {
        gustTarget = (Math.random() > 0.5 ? 1 : -1) * (0.96 + Math.random() * 1.10)
        nextGust = time + 3200 + Math.random() * 5600
      }
      gust += (gustTarget - gust) * (1 - Math.exp(-dt / 1180))

      const cloudCoverage = getCloudCoverage(time)
      stormSignal.mix = stormMix
      stormSignal.wind = gust * (0.92 + cloudCoverage * 0.30)
      pitchWorld.cloudCover += ((0.12 + cloudCoverage * 0.80) - pitchWorld.cloudCover) * (1 - Math.exp(-dt / 1800))

      const rumble = rumbleRef.current
      if (rumble && time - lastRumbleUpdate > 420) {
        lastRumbleUpdate = time
        const coverage = Math.max(0, Math.min(1, (pitchWorld.cloudCover - 0.08) / 0.84))
        const deepTarget = soundOnRef.current ? 0.017 + coverage * 0.018 : 0
        const textureTarget = soundOnRef.current ? 0.0035 + coverage * 0.0085 : 0
        if (Math.abs(deepTarget - lastDeepRumbleTarget) > 0.0008 || Number.isNaN(lastDeepRumbleTarget)) {
          setContinuousAudioTarget(rumble.deepGain.gain, deepTarget, rumble.ctx.currentTime, 1.15)
          lastDeepRumbleTarget = deepTarget
        }
        if (Math.abs(textureTarget - lastTextureRumbleTarget) > 0.0006 || Number.isNaN(lastTextureRumbleTarget)) {
          setContinuousAudioTarget(rumble.textureGain.gain, textureTarget, rumble.ctx.currentTime, 1.35)
          lastTextureRumbleTarget = textureTarget
        }
      }

      if (activeRef.current && stormMix > 0.58 && time >= nextStrike) {
        strike(time)
        if (queuedStrikeBurst > 0) {
          queuedStrikeBurst -= 1
          nextStrike = time + 1800 + Math.random() * 3200
        } else if (Math.random() < 0.26) {
          queuedStrikeBurst = 1 + Math.floor(Math.random() * 2)
          nextStrike = time + 6200 + Math.random() * 6200
        } else {
          nextStrike = time + 7800 + Math.random() * 12800
        }
      }

      if (activeRef.current && stormMix > 0.34 && time >= nextDistantThunder) {
        distantThunder(true)
        // Real thunder has a long natural tail. Leave genuine quiet between rolls
        // instead of layering samples every few seconds like the old synthetic bank.
        nextDistantThunder = time + 18_000 + Math.random() * 18_000
      }

      if (!activeRef.current && stormMix < 0.08 && !deepIdle) {
        nextStrike = time + 5200 + Math.random() * 7600
        queuedStrikeBurst = 0
        nextDistantThunder = time + 6200 + Math.random() * 6200
        deepIdle = true
      }

      if (time - lastCloudFrame < 40 && time > boltUntil) return
      lastCloudFrame = time

      let depthReveal = 0
      if (depthRevealStarted >= 0) {
        const age = time - depthRevealStarted
        const primary = age < 82 ? 1 - age / 82 : 0
        const secondary = age > 96 && age < 228 ? 0.62 * (1 - (age - 96) / 132) : 0
        const afterimage = age > 228 && age < 430 ? 0.16 * (1 - (age - 228) / 202) : 0
        depthReveal = Math.max(primary, secondary, afterimage) * depthRevealPower
      }

      if (cloudCoverage < 0.003 && time > boltUntil && depthReveal < 0.002) {
        if (!canvasCleared) {
          ctx.clearRect(0, 0, width, height)
          canvasCleared = true
        }
        stormSignal.flash = 0
        return
      }

      let flash = 0
      if (flashStarted >= 0) {
        const age = time - flashStarted
        const primary = age < 58 ? 1 - age / 58 : 0
        const secondary = age > 68 && age < 138 ? 0.34 * (1 - (age - 68) / 70) : 0
        flash = Math.max(primary, secondary) * flashPower
      }

      canvasCleared = false
      ctx.clearRect(0, 0, width, height)

      // Keep the lower world slightly storm-darkened without dimming the moon itself.
      ctx.fillStyle = `rgba(0, 0, 0, ${0.065 * cloudCoverage})`
      ctx.fillRect(0, height * 0.60, width, height * 0.40)

      if (upperLayer) drawDensityLayer(upperLayer, time, flash)
      if (mainLayer) drawDensityLayer(mainLayer, time, flash)
      ctx.globalAlpha = 1

      const forcedVisualMix = time < forcedVisualUntil ? 1 : 0
      const visualMix = Math.max(stormMix, forcedVisualMix)
      // The flash is brightest low down, behind the range, so every strike
      // throws the mountains up black against a white sky.
      const horizon = lakeTopY(width, height)
      if (flash > 0) {
        const a = flash * visualMix
        const sky = ctx.createLinearGradient(0, 0, 0, horizon)
        sky.addColorStop(0, `rgba(205, 218, 229, ${(0.06 * a).toFixed(4)})`)
        sky.addColorStop(0.62, `rgba(214, 224, 234, ${(0.15 * a).toFixed(4)})`)
        sky.addColorStop(1, `rgba(220, 228, 236, ${(0.2 * a).toFixed(4)})`)
        ctx.fillStyle = sky
        ctx.fillRect(0, 0, width, horizon)
        ctx.fillStyle = `rgba(205, 218, 229, ${(0.05 * a).toFixed(4)})`
        ctx.fillRect(0, horizon, width, height - horizon)
      }

      stormSignal.flash = flash * stormMix

      const boltFade = time < boltUntil ? Math.max(0, (boltUntil - time) / 210) * visualMix : 0
      if (boltBehindLand) drawBolts(boltFade)
      // The land stands in front of the clouds, the flash and far strikes.
      if (sceneRef.current !== 'black') {
        ctx.globalCompositeOperation = 'destination-out'
        drawLandSilhouette(ctx, width, height)
        ctx.globalCompositeOperation = 'source-over'
      }
      if (!boltBehindLand) drawBolts(boltFade)
    }

    const drawBolts = (fade: number) => {
      if (fade <= 0 || boltPaths.length === 0) return
      for (const path of boltPaths) {
        if (path.points.length < 2) continue
        ctx.beginPath()
        ctx.moveTo(path.points[0].x, path.points[0].y)
        for (let i = 1; i < path.points.length; i++) ctx.lineTo(path.points[i].x, path.points[i].y)
        ctx.strokeStyle = `rgba(225, 234, 240, ${path.alpha * fade})`
        ctx.lineWidth = path.width
        ctx.stroke()
      }
    }

    const resetTransientStormFrame = () => {
      flashStarted = -1
      flashPower = 0
      depthRevealStarted = -1
      depthRevealPower = 0
      forcedVisualUntil = -1
      boltUntil = -1
      boltPaths = []
      queuedStrikeBurst = 0
      stormSignal.flash = 0
      ctx.clearRect(0, 0, width, height)
      canvasCleared = true
    }

    const syncStormVisibility = () => {
      // Browsers can freeze canvas/audio callbacks at arbitrary points while a tab
      // is hidden. Never resume the literal last lightning frame when returning.
      resetTransientStormFrame()
      if (document.visibilityState === 'visible') {
        const now = worldClock.now()
        last = now
        lastCloudFrame = now
        nextStrike = now + 5200 + Math.random() * 7600
        nextDistantThunder = now + 6200 + Math.random() * 6200
      }
    }

    resize()
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', syncStormVisibility)
    window.addEventListener('pageshow', syncStormVisibility)
    raf = requestSceneFrame(draw)

    return () => {
      cancelSceneFrame(raf)
      worldClock.clearTimeout(idleTimer)
      window.removeEventListener('resize', resize)
      surface.dispose()
      document.removeEventListener('visibilitychange', syncStormVisibility)
      window.removeEventListener('pageshow', syncStormVisibility)
      stormSignal.mix = 0
      stormSignal.wind = 0
      stormSignal.flash = 0
    }
  }, [])

  return <canvas className="scene-canvas storm-layer-canvas" ref={canvasRef} aria-hidden="true" />
}

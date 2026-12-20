import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import { useEffect, useRef } from 'react'
import { setContinuousAudioTarget, getPitchAudio, getPitchAudioOutput, getPitchAudioTransientOutput } from '../audio/pitchAudio'
import { EMBER_FIRE_FILE, loadPitchAudioAsset } from '../audio/audioAssets'
import { lightningGroundStrikeSignal } from '../world/lightningSignal'
import {
  ensureWorld,
  groundSurfaceYAtIndex,
  pitchWorld,
  saveWorld,
  snowSurfaceYAtIndex,
  standingWaterSurfaceY,
  stormSignal,
  worldResetSignal,
  worldIndexAt,
} from '../world/worldState'
import { realClock, worldClock } from '../world/worldClock'
import { fbm2D } from '../world/distantLandscape'

// A weather-lit fire, in 60 Hz frames: a patch burns for a minute or so, its
// coals fade over two or three, and the scar it leaves lasts about half an hour.
const FUEL_BURN = 0.00017
const FUEL_REGROWTH = 1 / 2400
const COAL_FADE = 0.99964
const SCAR_FADE = 0.0000074

export function EmberScene({
  speed,
  soundOn,
  active,
  rainActive,
  snowActive,
  visible,
  externalMeteorId = 0,
}: {
  speed: number
  soundOn: boolean
  active: boolean
  rainActive: boolean
  snowActive: boolean
  visible: boolean
  externalMeteorId?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activeRef = useRef(active)
  const rainActiveRef = useRef(rainActive)
  const snowActiveRef = useRef(snowActive)
  const soundOnRef = useRef(soundOn)
  const speedRef = useRef(speed)
  const visibleRef = useRef(visible)
  const externalMeteorIdRef = useRef(externalMeteorId)

  useEffect(() => {
    activeRef.current = active
  }, [active])

  useEffect(() => {
    rainActiveRef.current = rainActive
  }, [rainActive])

  useEffect(() => {
    snowActiveRef.current = snowActive
  }, [snowActive])

  useEffect(() => {
    soundOnRef.current = soundOn
  }, [soundOn])

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  useEffect(() => {
    visibleRef.current = visible
  }, [visible])

  useEffect(() => {
    externalMeteorIdRef.current = externalMeteorId
  }, [externalMeteorId])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    const surface = createCanvasSurface(canvas, ctx, 1.5)
    let raf = 0
    let idleTimer = 0
    let last = worldClock.now()
    let meteorStartedAt = -1
    let wasActive = false
    let lastExternalMeteorId = externalMeteorIdRef.current
    let rainMix = rainActiveRef.current ? 1 : 0
    let snowMix = snowActiveRef.current ? 1 : 0

    let targetX = 0
    let targetY = 0
    let startX = 0
    let startY = 0
    let impacted = false
    let emberPurgeActive = false
    // 0 while the Ember scene holds its coals, easing to 1 once they are only
    // a fire out in the world, so the hand-over is a fade, not a step.
    let localMix = activeRef.current ? 0 : 1
    let hasIgnited = pitchWorld.ember.some((value) => value > 0.02) || pitchWorld.char.some((value) => value > 0.03)
    let impactAt = 0
    let impactIndex = 0

    let trail: Array<{ x: number; y: number; age: number }> = []
    let fragments: Array<{ x: number; y: number; vx: number; vy: number; life: number; size: number }> = []
    const sparks: Array<{ x: number; y: number; vx: number; vy: number; life: number; size: number }> = []
    const steam: Array<{ x: number; y: number; vx: number; vy: number; life: number; size: number; opacity: number }> = []
    const smoke: Array<{ x: number; y: number; vx: number; vy: number; life: number; size: number }> = []
    // Embers lifting off the flames into the dark.
    const motes: Array<{ x: number; y: number; vx: number; vy: number; life: number; size: number; seed: number }> = []
    // Pale ash lifting off a cold scar.
    const ash: Array<{ x: number; y: number; vx: number; vy: number; life: number; seed: number }> = []
    let lastLightningVersion = lightningGroundStrikeSignal.version
    let lastWorldResetVersion = worldResetSignal.version

    let fire = pitchWorld.ember
    let residue = pitchWorld.char
    // What a weather-lit fire can feed on: patches of ground with bare gaps
    // between them, so a fire takes one patch and stops at its edge.
    const fuelPhase = Math.random() * 1000
    let fuel = new Float32Array(0)
    let fuelCap = new Float32Array(0)
    let fireSnapshot = new Float32Array(fire.length)

    let audioCtx: AudioContext | null = null
    let whooshGain: GainNode | null = null
    let whooshFilter: BiquadFilterNode | null = null
    let whooshSource: AudioBufferSourceNode | null = null
    let fireGain: GainNode | null = null
    let fireFilter: BiquadFilterNode | null = null
    let fireSource: AudioBufferSourceNode | null = null
    let fireStopTimer = 0
    // A weather-lit fire that has burned out still leaves its scar for a
    // while; the crackle stops with the last of the heat.
    let fireIsLive = true
    let hissSource: AudioBufferSourceNode | null = null
    let hissGain: GainNode | null = null
    let hissFilter: BiquadFilterNode | null = null
    let hissLevel = 0
    let lastFireLevelNode: GainNode | null = null
    let lastFireLevel = Number.NaN
    let fireRecording: { ctx: AudioContext | null; buffer: AudioBuffer | null; failed: boolean } = {
      ctx: null,
      buffer: null,
      failed: false,
    }

    const ensureAudio = () => {
      audioCtx = getPitchAudio()
      return audioCtx
    }

    const disconnectWhoosh = (source = whooshSource, filter = whooshFilter, gain = whooshGain) => {
      try { source?.disconnect() } catch { /* harmless */ }
      try { filter?.disconnect() } catch { /* harmless */ }
      try { gain?.disconnect() } catch { /* harmless */ }
      if (whooshSource === source) {
        whooshSource = null
        whooshFilter = null
        whooshGain = null
      }
    }

    const disconnectFire = (source = fireSource, filter = fireFilter, gain = fireGain) => {
      try { source?.disconnect() } catch { /* harmless */ }
      try { filter?.disconnect() } catch { /* harmless */ }
      try { gain?.disconnect() } catch { /* harmless */ }
      if (fireSource === source) {
        fireSource = null
        fireFilter = null
        fireGain = null
        lastFireLevelNode = null
        lastFireLevel = Number.NaN
      }
    }

    const stopFireSound = (fadeSeconds = 0.24) => {
      const source = fireSource
      const filter = fireFilter
      const gain = fireGain
      if (!source || fireStopTimer) return
      if (gain && audioCtx && audioCtx.state !== 'closed') {
        gain.gain.cancelScheduledValues(audioCtx.currentTime)
        gain.gain.setTargetAtTime(0, audioCtx.currentTime, Math.max(0.03, fadeSeconds))
      }
      fireStopTimer = realClock.setTimeout(() => {
        fireStopTimer = 0
        if (fireSource !== source || (hasIgnited && fireIsLive && soundOnRef.current)) return
        try { source.stop() } catch { /* already stopped */ }
        disconnectFire(source, filter, gain)
      }, Math.max(260, fadeSeconds * 2800))
    }

    const startWhoosh = () => {
      if (!soundOnRef.current) return
      if (whooshSource) return
      const ac = ensureAudio()
      if (!ac) return

      const seconds = 2.8
      const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate)
      const data = buffer.getChannelData(0)
      let low = 0
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1
        low = low * 0.93 + white * 0.07
        data[i] = low * 0.42 + white * 0.05
      }

      const source = ac.createBufferSource()
      const filter = ac.createBiquadFilter()
      const gain = ac.createGain()
      source.buffer = buffer
      filter.type = 'bandpass'
      filter.frequency.value = 580
      filter.Q.value = 0.55
      gain.gain.value = 0

      source.connect(filter).connect(gain).connect(getPitchAudioTransientOutput(ac))
      source.start()
      gain.gain.setTargetAtTime(0.045, ac.currentTime, 0.38)
      filter.frequency.exponentialRampToValueAtTime(1250, ac.currentTime + 1.8)

      whooshSource = source
      whooshFilter = filter
      whooshGain = gain
      source.onended = () => disconnectWhoosh(source, filter, gain)
    }

    const impactSound = () => {
      if (!soundOnRef.current) return
      const ac = ensureAudio()
      if (!ac) return

      if (whooshGain) whooshGain.gain.setTargetAtTime(0, ac.currentTime, 0.055)

      const osc = ac.createOscillator()
      const impactGain = ac.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(82, ac.currentTime)
      osc.frequency.exponentialRampToValueAtTime(38, ac.currentTime + 0.28)
      impactGain.gain.setValueAtTime(0.0001, ac.currentTime)
      impactGain.gain.exponentialRampToValueAtTime(0.17, ac.currentTime + 0.012)
      impactGain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.42)
      osc.connect(impactGain).connect(getPitchAudioTransientOutput(ac))
      osc.onended = () => {
        try { osc.disconnect() } catch { /* harmless */ }
        try { impactGain.disconnect() } catch { /* harmless */ }
      }
      osc.start()
      osc.stop(ac.currentTime + 0.46)

      const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.32), ac.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) {
        const envelope = Math.exp(-i / (ac.sampleRate * 0.052))
        data[i] = (Math.random() * 2 - 1) * envelope
      }
      const source = ac.createBufferSource()
      const filter = ac.createBiquadFilter()
      const gain = ac.createGain()
      source.buffer = buffer
      filter.type = 'lowpass'
      filter.frequency.value = 850
      gain.gain.value = 0.055
      source.connect(filter).connect(gain).connect(getPitchAudioTransientOutput(ac))
      source.onended = () => {
        try { source.disconnect() } catch { /* harmless */ }
        try { filter.disconnect() } catch { /* harmless */ }
        try { gain.disconnect() } catch { /* harmless */ }
      }
      source.start()
    }

    /** Rain or snow on a fire: a soft hiss of steam that rises with the cooling. */
    const syncHiss = (target: number) => {
      const ac = soundOnRef.current ? ensureAudio() : null
      if (!ac || target < 0.0004) {
        if (hissSource && hissGain && audioCtx) {
          const source = hissSource
          const filter = hissFilter
          const gain = hissGain
          hissSource = null
          hissGain = null
          hissFilter = null
          gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.6)
          try { source.stop(audioCtx.currentTime + 3) } catch { /* already stopped */ }
          source.onended = () => {
            try { source.disconnect() } catch { /* harmless */ }
            try { filter?.disconnect() } catch { /* harmless */ }
            try { gain.disconnect() } catch { /* harmless */ }
          }
        }
        hissLevel = 0
        return
      }
      if (!hissSource) {
        const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * 3), ac.sampleRate)
        const data = buffer.getChannelData(0)
        let flutter = 0
        for (let i = 0; i < data.length; i++) {
          // White noise, swelling and sputtering the way steam does.
          flutter = flutter * 0.9996 + (Math.random() - 0.5) * 0.0016
          const sputter = 0.55 + Math.max(-0.45, Math.min(0.45, flutter * 14))
          data[i] = (Math.random() * 2 - 1) * sputter
        }
        const source = ac.createBufferSource()
        const filter = ac.createBiquadFilter()
        const gain = ac.createGain()
        source.buffer = buffer
        source.loop = true
        filter.type = 'bandpass'
        filter.frequency.value = 5200
        filter.Q.value = 0.7
        gain.gain.value = 0
        source.connect(filter).connect(gain).connect(getPitchAudioOutput(ac))
        source.start(ac.currentTime, Math.random() * 3)
        hissSource = source
        hissFilter = filter
        hissGain = gain
      }
      if (hissGain && Math.abs(target - hissLevel) > 0.0004) {
        setContinuousAudioTarget(hissGain.gain, target, ac.currentTime, 0.5)
        hissLevel = target
      }
    }

    const syncFireSound = () => {
      if (!soundOnRef.current || !hasIgnited || !fireIsLive) {
        stopFireSound()
        return
      }

      if (fireStopTimer) {
        realClock.clearTimeout(fireStopTimer)
        fireStopTimer = 0
      }
      const ac = ensureAudio()
      if (!ac) return
      if (fireSource) return

      // Prefer the recorded fire bed (CC0, see AUDIO_SOURCES.md). This runs every
      // frame, so a pending load simply means "try again next frame"; only a failed
      // load falls through to the procedural bed below.
      if (fireRecording.ctx !== ac) {
        fireRecording = { ctx: ac, buffer: null, failed: false }
        const request = fireRecording
        void loadPitchAudioAsset(ac, EMBER_FIRE_FILE).then(
          (buffer) => { request.buffer = buffer },
          () => { request.failed = true },
        )
      }
      if (fireRecording.buffer) {
        const buffer = fireRecording.buffer
        const source = ac.createBufferSource()
        const filter = ac.createBiquadFilter()
        const gain = ac.createGain()
        source.buffer = buffer
        source.loop = true
        // Calibrated so the existing heat → level mapping below lands at the same
        // loudness as the procedural bed; the gentle lowpass softens close crackles.
        filter.type = 'lowpass'
        filter.frequency.value = 6000
        gain.gain.value = 0
        source.connect(filter).connect(gain).connect(getPitchAudioOutput(ac))
        source.start(ac.currentTime, Math.random() * buffer.duration)
        fireSource = source
        fireFilter = filter
        fireGain = gain
        source.onended = () => disconnectFire(source, filter, gain)
        return
      }
      if (!fireRecording.failed) return

      const seconds = 4
      const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate)
      const data = buffer.getChannelData(0)
      let low = 0
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1
        low = low * 0.955 + white * 0.045
        const pop = Math.random() > 0.9989 ? (Math.random() * 2 - 1) * 0.7 : 0
        data[i] = low * 0.28 + white * 0.018 + pop
      }

      const source = ac.createBufferSource()
      const filter = ac.createBiquadFilter()
      const gain = ac.createGain()
      source.buffer = buffer
      source.loop = true
      filter.type = 'lowpass'
      filter.frequency.value = 1800
      gain.gain.value = 0
      source.connect(filter).connect(gain).connect(getPitchAudioOutput(ac))
      source.start()
      fireSource = source
      fireFilter = filter
      fireGain = gain
      source.onended = () => disconnectFire(source, filter, gain)
    }

    const seeded = (i: number) => {
      const n = Math.sin(i * 12.9898 + 78.233) * 43758.5453
      return n - Math.floor(n)
    }

    const ensureFuel = () => {
      if (fuel.length === fire.length) return
      fuelCap = new Float32Array(fire.length)
      for (let i = 0; i < fuelCap.length; i++) {
        const stand = fbm2D(i * 0.034, fuelPhase, 61.7) * 0.5 + 0.5
        const tuft = fbm2D(i * 0.21, fuelPhase, 17.9) * 0.5 + 0.5
        fuelCap[i] = Math.max(0, Math.min(1, (stand - 0.47) / 0.2)) * (0.7 + tuft * 0.3)
      }
      fuel = Float32Array.from(fuelCap)
    }

    const ensureFields = () => {
      fire = pitchWorld.ember
      residue = pitchWorld.char
      if (fireSnapshot.length !== fire.length) fireSnapshot = new Float32Array(fire.length)
    }

    const emberSurfaceYAtIndex = (index: number) => {
      const i = Math.max(0, Math.min(pitchWorld.drifts.length - 1, index))
      return groundSurfaceYAtIndex(i, height) - pitchWorld.drifts[i]
    }

    const emberSurfaceYAtX = (x: number) => emberSurfaceYAtIndex(worldIndexAt(x, width))
    const visibleSurfaceYAtX = (x: number) => snowSurfaceYAtIndex(worldIndexAt(x, width), height)

    const fireSurfaceYAtIndex = (index: number) => emberPurgeActive
      ? emberSurfaceYAtIndex(index)
      : snowSurfaceYAtIndex(index, height)

    const steamSurfaceYAtIndex = (index: number) => {
      const drySurface = emberSurfaceYAtIndex(index)
      const waterSurface = standingWaterSurfaceY(height)
      return Number.isFinite(waterSurface) ? Math.min(drySurface, waterSurface) : drySurface
    }

    const chooseTrajectory = () => {
      targetX = width * (0.28 + Math.random() * 0.44)
      targetY = activeRef.current ? emberSurfaceYAtX(targetX) : visibleSurfaceYAtX(targetX)

      const fromLeft = Math.random() > 0.5
      const horizontalDistance = width * (0.28 + Math.random() * 0.18)
      startX = targetX + (fromLeft ? -horizontalDistance : horizontalDistance)
      startX = Math.max(width * 0.08, Math.min(width * 0.92, startX))
      startY = 10 + Math.random() * Math.min(22, height * 0.025)
    }

    const spawnSteam = (index: number, amount: number) => {
      if (amount <= 0.010) return
      const x = Math.min(width, index * 6) + (Math.random() - 0.5) * 8
      const y = steamSurfaceYAtIndex(index) - 2
      const count = Math.min(4, Math.max(1, Math.round(amount * 12)))
      for (let i = 0; i < count; i++) {
        steam.push({
          x: x + (Math.random() - 0.5) * 4,
          y: y - Math.random() * 2,
          vx: (Math.random() - 0.5) * 0.10,
          vy: -(0.12 + Math.random() * 0.18),
          life: 0.85 + Math.random() * 0.70,
          size: 2.2 + Math.random() * 3.8,
          opacity: 0.032,
        })
      }
      if (steam.length > 220) {
        const excess = steam.length - 220
        steam.copyWithin(0, excess)
        steam.length = 220
      }
    }


    const spawnLightningSteam = (index: number, strength: number) => {
      const x = Math.min(width, index * 6)
      const y = steamSurfaceYAtIndex(index) - 2
      const count = 5 + Math.floor(strength * 4)
      for (let i = 0; i < count; i++) {
        const spread = 7 + strength * 8
        steam.push({
          x: x + (Math.random() - 0.5) * spread,
          y: y - Math.random() * 3,
          vx: (Math.random() - 0.5) * (0.16 + strength * 0.08),
          vy: -(0.18 + Math.random() * 0.24 + strength * 0.06),
          life: 0.95 + Math.random() * 0.75,
          size: 3.0 + Math.random() * 4.8 + strength * 1.2,
          opacity: 0.060 + Math.random() * 0.025,
        })
      }
      if (steam.length > 220) {
        const excess = steam.length - 220
        steam.copyWithin(0, excess)
        steam.length = 220
      }
    }

    const consumeWorldReset = (time: number) => {
      if (worldResetSignal.version === lastWorldResetVersion) return
      lastWorldResetVersion = worldResetSignal.version
      hasIgnited = false
      meteorStartedAt = -1
      impacted = false
      emberPurgeActive = false
      impactAt = 0
      impactIndex = 0
      trail.length = 0
      fragments.length = 0
      sparks.length = 0
      steam.length = 0
      smoke.length = 0
      fireSnapshot.fill(0)

      if (whooshSource) {
        const source = whooshSource
        const filter = whooshFilter
        const gain = whooshGain
        try { source.stop() } catch { /* already stopped */ }
        disconnectWhoosh(source, filter, gain)
      }
      stopFireSound(0.12)
      if (activeRef.current) beginMeteor(time)
    }

    const consumeLightningStrike = () => {
      const signal = lightningGroundStrikeSignal
      if (signal.version === lastLightningVersion) return
      lastLightningVersion = signal.version
      if (signal.scene !== 'ember' && signal.scene !== 'black') {
        // Where lightning lands there is always something to catch.
        ensureFields()
        ensureFuel()
        for (let offset = -4; offset <= 4; offset++) {
          const i = signal.index + offset
          if (i > 0 && i < fuel.length - 1) fuel[i] = Math.max(fuel[i], 0.55 + 0.25 * (1 - Math.abs(offset) / 5))
        }
      }

      if (signal.scene === 'snow') {
        hasIgnited = true
        for (let i = 0; i < 14; i++) {
          spawnSpark(signal.index + Math.floor((Math.random() - 0.5) * 6), 1.02 + signal.strength * 0.28)
        }
        spawnSteam(signal.index, 0.34 + signal.strength * 0.20)
        spawnLightningSteam(signal.index, 0.94 + signal.strength * 0.56)
        spawnSmoke(signal.index, 0.42 + signal.strength * 0.24)
        spawnSmoke(signal.index + (Math.random() < 0.5 ? -2 : 2), 0.28 + signal.strength * 0.18)
      } else if (signal.scene === 'ember') {
        // The Storm layer already preserves Ember's established strike heat.
        // This only guarantees the persistent fire simulation is awake.
        hasIgnited = true
      } else if (signal.scene === 'calm') {
        hasIgnited = true
        spawnSmoke(signal.index, 0.40 + signal.strength * 0.22)
        for (let i = 0; i < 12; i++) {
          spawnSpark(signal.index + Math.floor((Math.random() - 0.5) * 6), 0.95 + signal.strength * 0.25)
        }
      } else if (signal.scene === 'rain') {
        hasIgnited = true
        spawnLightningSteam(signal.index, 1.10 + signal.strength * 0.72)
        spawnSteam(signal.index, 0.70 + signal.strength * 0.45)
        spawnSmoke(signal.index, 0.30 + signal.strength * 0.18)
        for (let i = 0; i < 7; i++) {
          spawnSpark(signal.index + Math.floor((Math.random() - 0.5) * 5), 0.78 + signal.strength * 0.20)
        }
      }
    }

    const spawnSmoke = (index: number, strength: number) => {
      if (strength <= 0.12) return
      const x = Math.min(width, index * 6) + (Math.random() - 0.5) * 6
      const y = fireSurfaceYAtIndex(index) - 4
      smoke.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 0.08,
        vy: -(0.08 + Math.random() * 0.14),
        life: 0.75 + Math.random() * 0.90,
        size: 4 + strength * 8 + Math.random() * 5,
      })
      if (smoke.length > 180) {
        const excess = smoke.length - 180
        smoke.copyWithin(0, excess)
        smoke.length = 180
      }
    }

    const spawnSpark = (index: number, strength: number, count = 1) => {
      if (strength < 0.28) return
      const x = Math.min(width, index * 6) + (Math.random() - 0.5) * 6
      const y = fireSurfaceYAtIndex(index) - 2
      for (let i = 0; i < count; i++) {
        const lift = Math.max(0, strength - 0.35)
        sparks.push({
          x: x + (Math.random() - 0.5) * 3.4,
          y: y - Math.random() * 1.8,
          vx: (Math.random() - 0.5) * (0.42 + lift * 0.18),
          vy: -(0.72 + Math.random() * 1.02 + lift * (0.18 + Math.random() * 0.24)),
          life: 0.36 + Math.random() * 0.34 + lift * Math.random() * 0.10,
          size: 0.85 + Math.random() * 1.08,
        })
      }
      if (sparks.length > 195) {
        const excess = sparks.length - 195
        sparks.copyWithin(0, excess)
        sparks.length = 195
      }
    }

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      surface.resize(width, height)
      ensureWorld(width, height)
      ensureFields()
    }

    /** A fireball on its way down, not landed yet. */
    const fireballIncoming = () => meteorStartedAt >= 0 && !impacted

    const beginMeteor = (time: number) => {
      if (whooshSource) {
        const source = whooshSource
        const filter = whooshFilter
        const gain = whooshGain
        try { source.stop() } catch { /* already finished */ }
        disconnectWhoosh(source, filter, gain)
      }
      meteorStartedAt = time
      impacted = false
      trail = []
      fragments = []
      chooseTrajectory()
    }

    const applyImpact = (time: number) => {
      if (impacted) return
      impacted = true
      hasIgnited = true
      // Only the dedicated Ember scene owns the world-clearing purge. Autonomous
      // meteor impacts during Rain/Snow stay local and are allowed to lose their
      // fight with the weather instead of secretly turning the world into Ember.
      const fullEmberTakeover = activeRef.current
      emberPurgeActive = fullEmberTakeover
      impactAt = time
      impactIndex = worldIndexAt(targetX, width)

      const impactRadius = 10
      for (let offset = -impactRadius; offset <= impactRadius; offset++) {
        const idx = impactIndex + offset
        if (idx <= 1 || idx >= pitchWorld.drifts.length - 2) continue
        const normalized = Math.abs(offset) / impactRadius
        const strength = Math.max(0, 1 - normalized * normalized)

        pitchWorld.drifts[idx] = Math.max(0, pitchWorld.drifts[idx] - 9.2 * strength)
        const evaporated = pitchWorld.water[idx] * strength * 0.94
        pitchWorld.water[idx] = Math.max(0, pitchWorld.water[idx] - evaporated)
        pitchWorld.ice[idx] = Math.max(0, pitchWorld.ice[idx] - strength * 1.10)
        if (evaporated > 0.02 || pitchWorld.waterLevel > 0.025) {
          spawnSteam(idx, 0.72 + strength * 1.20 + evaporated * 0.28)
        }
        residue[idx] = Math.max(residue[idx], strength * 0.42)
      }

      // Ember is a world-transforming event, not a local hydrology interaction.
      // Flash-boil enough of the shared flood plane to feel violent without
      // carving a geometric notch into the water/ice surface.
      if (pitchWorld.waterLevel > 0.025) {
        spawnLightningSteam(impactIndex, 1.70)
        spawnLightningSteam(Math.max(1, impactIndex - 4), 1.18)
        spawnLightningSteam(Math.min(pitchWorld.water.length - 2, impactIndex + 4), 1.18)
      }
      pitchWorld.waterLevel = Math.max(0, pitchWorld.waterLevel - (fullEmberTakeover ? 0.085 : 0.018))

      targetY = fullEmberTakeover ? emberSurfaceYAtX(targetX) : visibleSurfaceYAtX(targetX)

      for (let offset = -2; offset <= 2; offset++) {
        const idx = impactIndex + offset
        if (idx > 0 && idx < fire.length - 1) fire[idx] = Math.max(fire[idx], 0.85 - Math.abs(offset) * 0.12)
      }

      fragments = Array.from({ length: 24 }, () => {
        const angle = Math.PI * (1.08 + Math.random() * 0.84)
        const force = 1.6 + Math.random() * 4.8
        return {
          x: targetX,
          y: targetY - 3,
          vx: Math.cos(angle) * force,
          vy: Math.sin(angle) * force - 1.2,
          life: 0.55 + Math.random() * 0.65,
          size: 0.7 + Math.random() * 1.5,
        }
      })

      for (let k = 0; k < 10; k++) spawnSpark(impactIndex + Math.floor((Math.random() - 0.5) * 3), 1)

      impactSound()
      syncFireSound()
      saveWorld()
    }

    const updateFire = (time: number, dt: number) => {
      if (!hasIgnited) return
      ensureFields()
      const incoming = fireballIncoming()

      const scaled = (dt / 16.67) * speedRef.current
      fireSnapshot.set(fire)
      const previous = fireSnapshot
      fire[0] = 0
      fire[fire.length - 1] = 0
      residue[0] = 0
      residue[residue.length - 1] = 0
      let totalHeat = 0
      let maxHeat = 0
      let maxResidue = 0
      const impactAge = (time - impactAt) / 1000

      // Keep an ignition source alive briefly at the strike point.
      if (impactAge < 4.2) {
        for (let offset = -3; offset <= 3; offset++) {
          const idx = impactIndex + offset
          if (idx <= 0 || idx >= previous.length - 1) continue
          const strength = Math.max(0, 1 - Math.abs(offset) / 4)
          previous[idx] = Math.max(previous[idx], 0.72 * strength + Math.max(0, 0.35 - impactAge * 0.08))
        }
      }

      // A fire the weather lit (lightning, a falling star) burns where it
      // landed: it creeps through the patch of ground it can feed on, burns
      // down to coals and goes out, and the weather can fight it as it goes.
      // Only the Ember scene's own meteor still sweeps the whole world.
      const localFire = (!activeRef.current || incoming) && !emberPurgeActive
      if (localFire) {
        ensureFuel()
        const perSecond = scaled / 60
        const wind = stormSignal.wind * stormSignal.mix
        const ground = pitchWorld.wetness
        let cooledTotal = 0
        if (impactAge < 4.2) {
          for (let offset = -3; offset <= 3; offset++) {
            const idx = impactIndex + offset
            if (idx <= 0 || idx >= previous.length - 1) continue
            previous[idx] = Math.max(previous[idx], 0.5 * Math.max(0, 1 - Math.abs(offset) / 4))
          }
        }
        for (let i = 1; i < previous.length - 1; i++) {
          let heat = previous[i]
          const snow = pitchWorld.drifts[i]
          // How hard this spot is to burn: lying snow, a soaked surface, a puddle.
          const damp = Math.min(1, snow * 0.07 + ground * 0.75 + Math.min(1, pitchWorld.water[i] / 2.5) * 0.5)
          // Burned ground only grows back once it is cold and the scar has gone.
          if (heat === 0 && residue[i] < 0.05) fuel[i] = Math.min(fuelCap[i], fuel[i] + FUEL_REGROWTH * perSecond)

          if (heat < 0.012) {
            heat = 0
            // Catching from a burning neighbour: the front creeps a cell at a
            // time, faster downwind, and stalls on bare or wet ground.
            const left = previous[i - 1]
            const right = previous[i + 1]
            const push = left * (1 + Math.max(0, wind) * 0.5) + right * (1 + Math.max(0, -wind) * 0.5)
            if (push > 0.2 && fuel[i] > 0.12) {
              const chance = 0.016 * scaled * push * fuel[i]
                * Math.max(0, 1 - damp * 1.25) * (1 - rainMix * 0.96) * (1 - snowMix * 0.85)
              if (Math.random() < chance) heat = 0.16
            }
          } else {
            const burning = fuel[i] > 0.04
            if (burning) fuel[i] = Math.max(0, fuel[i] - FUEL_BURN * scaled * (0.4 + heat))
            // Flames stand while there is fuel, sag as it runs out and under
            // weather; the coals that are left fade over a couple of minutes.
            const shape = 0.85 + 0.3 * seeded(i * 3.7)
            const smother = (1 - damp * 0.88) * (1 - rainMix * 0.55) * (1 - snowMix * 0.42)
            const target = burning ? (0.26 + 0.62 * Math.min(1, fuel[i] * 1.6)) * shape * smother : 0
            if (target > heat) heat += (target - heat) * Math.min(1, 0.03 * scaled)
            else if (burning) heat += (target - heat) * Math.min(1, 0.018 * scaled)
            else heat *= Math.pow(COAL_FADE, scaled)

            // Rain and snow cool it directly too, with steam where they hit.
            const cooling = (rainMix * 0.0006 + snowMix * 0.00028) * scaled * (0.7 + seeded(i * 5) * 0.6)
            if (cooling > 0) {
              const cooled = Math.min(heat, cooling)
              heat -= cooled
              cooledTotal += cooled / scaled
              if (Math.random() < Math.min(0.3, cooled * 70)) spawnSteam(i, 0.18 + cooled * 60)
            }
            if (heat < 0.012) heat = 0
          }

          fire[i] = heat
          totalHeat += heat
          if (heat > maxHeat) maxHeat = heat

          if (heat > 0.04) {
            residue[i] = Math.min(1, residue[i] + heat * 0.0011 * scaled)
            const melt = Math.min(pitchWorld.drifts[i], heat * 0.03 * scaled)
            if (melt > 0) {
              pitchWorld.drifts[i] -= melt
              // Snow melted by the fire mostly goes up as steam; the rest runs off.
              pitchWorld.water[i] = Math.min(9, pitchWorld.water[i] + melt * 0.025)
              if (Math.random() < Math.min(0.4, melt * 0.6)) spawnSteam(i, melt * 0.9)
            }
            const thaw = Math.min(pitchWorld.ice[i] || 0, heat * 0.014 * scaled)
            if (thaw > 0) pitchWorld.ice[i] -= thaw
            const evap = Math.min(pitchWorld.water[i], heat * 0.05 * scaled)
            if (evap > 0) {
              pitchWorld.water[i] -= evap
              if (Math.random() < Math.min(0.3, 0.05 + evap * 1.6)) spawnSteam(i, evap * 1.8)
            }
            if (heat > 0.34 && Math.random() < 0.016 * scaled) spawnSpark(i, heat)
            if (heat > 0.62 && Math.random() < 0.002 * scaled) spawnSpark(i, heat, 2 + Math.floor(Math.random() * 3))
            if (heat > 0.18 && Math.random() < 0.009 * scaled) spawnSmoke(i, heat)
          }
          if (heat > 0.004 && heat <= 0.04 && residue[i] > 0.2 && Math.random() < 0.0035 * scaled) {
            // The last of the coals still sends up a thread of smoke.
            spawnSmoke(i, 0.16 + residue[i] * 0.2)
          }

          // The scar outlasts the fire by half an hour or so. Rain darkens and
          // slowly washes it; snow only covers it.
          const wash = SCAR_FADE + rainMix * SCAR_FADE * 1.6
          residue[i] = Math.max(0, residue[i] - wash * scaled)
          if (residue[i] > maxResidue) maxResidue = residue[i]
        }
        syncHiss(soundOnRef.current ? Math.min(0.022, cooledTotal * 0.35) : 0)
      } else {
      ensureFuel()
      for (let i = 1; i < previous.length - 1; i++) {
        const here = previous[i]
        const neighbor = Math.max(previous[i - 1], previous[i + 1])
        const randomBias = 0.97 + seeded(i) * 0.035
        const snow = pitchWorld.drifts[i]
        // Once Ember lands, standing water/ice becomes fuel for steam rather than
        // a brake on the scene. Snow keeps its established resistance/melt behaviour.
        const moisture = Math.min(0.55, snow * 0.018)

        let heat = here * Math.pow(0.9965, scaled)
        const weatherSuppression = rainMix * 0.105 + snowMix * 0.058
        const spread = neighbor * (0.985 + randomBias * 0.007 - moisture * 0.070 - weatherSuppression)
        heat = Math.max(heat, spread)

        if (neighbor > 0.20 && residue[i] > 0.05) {
          heat = Math.max(heat, neighbor * (0.986 + randomBias * 0.004))
        }

        if (residue[i] > 0.20) {
          // Char remembers heat but is not an infinite fuel source. A burned
          // patch can smoulder for a while, then cool into a visible scar.
          // Through the ember spell itself the coals keep more heat, so there
          // is something left to fade as the sky clears, or for rain to put out.
          // Ember is always lit from the sky: while its fireball is still
          // falling, old scorched ground goes on cooling, and only turns back
          // into a bed of coals once the fireball has landed.
          heat = Math.max(heat, activeRef.current && !incoming ? Math.min(0.055, residue[i] * 0.12) : residue[i] * 0.045)
        }

        heat *= 1 - Math.min(0.32, moisture * 0.18)

        // Incoming rain/snow cools the persistent fire rather than replacing it.
        const weatherScale = dt / 16.67
        const cooling =
          rainMix * 0.0028 * weatherScale +
          snowMix * 0.0014 * weatherScale
        const cooled = Math.min(heat, cooling * (0.72 + seeded(i * 5) * 0.42))
        if (cooled > 0) {
          heat -= cooled
          if (Math.random() < Math.min(0.18, cooled * 18)) {
            spawnSteam(i, cooled * (rainMix > snowMix ? 12 : 9))
          }
        }

        residue[i] = Math.max(
          0,
          residue[i] -
            (rainMix * 0.00115 + snowMix * 0.00058) * weatherScale
        )

        heat = Math.max(0, Math.min(1, heat))
        // The sweep uses the ground up as it goes: when the scene hands back to
        // the world's own weather, the last coals have nothing left to catch,
        // so they die down instead of flaring into a second fire.
        if (heat > 0.04 || residue[i] > 0.05) fuel[i] = 0
        fire[i] = heat
        totalHeat += heat
        if (heat > maxHeat) maxHeat = heat
        if (residue[i] > maxResidue) maxResidue = residue[i]

        if (heat > 0.06) {
          residue[i] = Math.min(1, residue[i] + heat * 0.00145 * scaled)

          const melt = Math.min(pitchWorld.drifts[i], heat * 0.176 * scaled)
          if (melt > 0) {
            pitchWorld.drifts[i] = Math.max(0, pitchWorld.drifts[i] - melt)
            spawnSteam(i, melt)
          }

          const thaw = Math.min(pitchWorld.ice[i] || 0, heat * 0.020 * scaled)
          if (thaw > 0) {
            pitchWorld.ice[i] = Math.max(0, pitchWorld.ice[i] - thaw)
            if (Math.random() < Math.min(0.38, 0.08 + thaw * 5.5)) spawnSteam(i, thaw * 2.2)
          }

          const evap = Math.min(pitchWorld.water[i], heat * 0.115 * scaled)
          if (evap > 0) {
            pitchWorld.water[i] = Math.max(0, pitchWorld.water[i] - evap)
            if (Math.random() < Math.min(0.36, 0.07 + evap * 1.7)) spawnSteam(i, evap * 2.0)
          }

          // The advancing fire front visibly hisses through the flood/ice while
          // the shared water level drops as one coherent plane.
          if (pitchWorld.waterLevel > 0.025 && Math.random() < Math.min(0.065, heat * 0.050 * scaled)) {
            spawnSteam(i, 0.20 + heat * pitchWorld.waterLevel * 0.95)
          }

          if (heat > 0.34 && Math.random() < 0.0195 * scaled) spawnSpark(i, heat)
          if (heat > 0.62 && Math.random() < 0.0022 * scaled) {
            spawnSpark(i, heat, 2 + Math.floor(Math.random() * 3))
          }
          if ((heat > 0.20 || residue[i] > 0.34) && Math.random() < 0.010 * scaled) {
            spawnSmoke(i, Math.max(heat, residue[i] * 0.8))
          }
        } else {
          // Through the ember spell the burned ground stays a bed of live
          // coals, with now and then a spark. Once the sky moves on they cool:
          // over a couple of minutes as it clears, or hissing under rain.
          if (activeRef.current && !incoming) {
            if (residue[i] > 0.3 && Math.random() < 0.000012 * scaled) spawnSpark(i, 0.42 + residue[i] * 0.2)
          } else {
            residue[i] = Math.max(0, residue[i] - 0.000018 * scaled)
          }
          if (residue[i] > 0.28 && Math.random() < 0.004 * scaled) {
            spawnSmoke(i, residue[i] * 0.7)
          }
        }
      }
      }

      pitchWorld.ember = fire
      pitchWorld.char = residue
      fireIsLive = !localFire || maxHeat > 0

      const heatCoverage = Math.min(1, totalHeat / Math.max(1, fire.length * 0.20))

      if (emberPurgeActive) {
        // Ember deliberately returns the material state to dry terrain quickly.
        // The flood remains perfectly level while it falls away, so there are no
        // local water craters; steam along the fire front carries the transition.
        const purgeRate = (0.00135 + heatCoverage * 0.00090) * scaled * Math.max(0.62, 1 - rainMix * 0.40)
        pitchWorld.waterLevel = Math.max(0, pitchWorld.waterLevel - purgeRate)
        pitchWorld.wetness = Math.max(0, pitchWorld.wetness - (0.0015 + heatCoverage * 0.0012) * scaled)

        for (let i = 1; i < pitchWorld.ice.length - 1; i++) {
          pitchWorld.ice[i] = Math.max(0, pitchWorld.ice[i] - (0.0048 + heatCoverage * 0.0030) * scaled)
          pitchWorld.water[i] = Math.max(0, pitchWorld.water[i] - (0.030 + heatCoverage * 0.055) * scaled)
        }

  
        if (pitchWorld.waterLevel <= 0.025) {
          pitchWorld.waterLevel = 0
          pitchWorld.water.fill(0)
          pitchWorld.ice.fill(0)
          pitchWorld.wetness = 0
          emberPurgeActive = false
        }
      } else if (!localFire) {
        pitchWorld.wetness = Math.max(0, pitchWorld.wetness - 0.0005 * scaled * Math.max(0.15, 1 - rainMix))
      }

      // `hasIgnited` used to remain latched forever after the first strike/meteor,
      // leaving this whole-world simulation running at ~30 Hz for the rest of an
      // overnight session. Keep the accepted cooling/char aftermath intact, then
      // genuinely put Ember to sleep once every visible/fuel-bearing trace is gone.
      if (!emberPurgeActive && impactAge >= 4.2 && maxHeat < 0.008 && maxResidue < 0.03) {
        hasIgnited = false
        syncHiss(0)
        for (let i = 0; i < fire.length; i++) {
          if (fire[i] < 0.008) fire[i] = 0
          if (residue[i] < 0.03) residue[i] = 0
        }
      }

      // Only once a fireball has really landed: this used to run on the age of
      // the last landing, so while an old fire smouldered it cancelled every
      // new fireball the moment it set off.
      if (impacted && impactAge >= 4.2 && fragments.length === 0) {
        impacted = false
        meteorStartedAt = -1
        trail.length = 0
      }

      if (fireGain && audioCtx) {
        const floor = localFire ? Math.min(0.018, totalHeat * 0.004) : 0.018
        const level = soundOnRef.current ? Math.min(0.085, floor + totalHeat / fire.length * 0.18) : 0
        if (fireGain !== lastFireLevelNode) {
          lastFireLevelNode = fireGain
          lastFireLevel = Number.NaN
        }
        if (level !== lastFireLevel) {
          setContinuousAudioTarget(fireGain.gain, level, audioCtx.currentTime, 0.25)
          lastFireLevel = level
        }
      } else {
        lastFireLevelNode = null
        lastFireLevel = Number.NaN
      }
    }

    const drawMeteor = (time: number, render: boolean) => {
      if (meteorStartedAt < 0 || impacted) return

      const elapsed = time - meteorStartedAt
      const fallDuration = 2250 / Math.min(1.35, 0.92 + Math.sqrt(speedRef.current) * 0.08)

      startWhoosh()

      const raw = Math.min(1, elapsed / fallDuration)
      const t = raw * (0.34 + raw * 0.66)
      const x = startX + (targetX - startX) * t
      const y = startY + (targetY - startY) * t

      trail.push({ x, y, age: time })
      if (trail.length > 16) {
        trail.copyWithin(0, trail.length - 16)
        trail.length = 16
      }

      if (render) {
        for (let i = 0; i < trail.length; i++) {
          const point = trail[i]
          const age = Math.min(1, (time - point.age) / 460)
          const alpha = (1 - age) * (0.05 + raw * 0.20) * (i / trail.length)
          const radius = 0.8 + (i / trail.length) * (1.5 + raw * 1.6)
          ctx.beginPath()
          ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(191, 92, 39, ${alpha})`
          ctx.fill()
        }

        ctx.beginPath()
        ctx.arc(x, y, 2.2 + raw * 2.6, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(165, 65, 25, ${0.34 + raw * 0.28})`
        ctx.fill()

        ctx.beginPath()
        ctx.arc(x, y, 1.15 + raw * 1.25, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(238, 151, 82, ${0.58 + raw * 0.30})`
        ctx.fill()

        ctx.beginPath()
        ctx.arc(x - 0.4, y - 0.4, 0.65 + raw * 0.45, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255, 224, 176, ${0.70 + raw * 0.24})`
        ctx.fill()

        if (raw > 0.72) {
          const warmth = (raw - 0.72) / 0.28
          const groundWidth = 24 + warmth * 80
          ctx.fillStyle = `rgba(118, 42, 18, ${warmth * 0.042})`
          ctx.fillRect(targetX - groundWidth / 2, targetY - 2, groundWidth, 4)
        }
      }

      if (raw >= 1) applyImpact(time)
    }

    const drawImpact = (time: number, dt: number, render: boolean) => {
      if (!impacted) return
      const age = (time - impactAt) / 1000

      if (render && age < 0.11) {
        const flash = 1 - age / 0.11
        ctx.fillStyle = `rgba(216, 154, 101, ${flash * 0.065})`
        ctx.fillRect(0, 0, width, height)
      }

      const dtScale = dt / 16.67
      let fragmentWrite = 0
      for (let fragmentRead = 0; fragmentRead < fragments.length; fragmentRead++) {
        const fragment = fragments[fragmentRead]
        if (fragment.life <= 0) continue
        fragment.vy += 0.11 * dtScale
        fragment.x += fragment.vx * dtScale
        fragment.y += fragment.vy * dtScale
        fragment.life -= 0.018 * dtScale
        if (fragment.life <= 0) continue

        if (render) {
          ctx.fillStyle = `rgba(224, 91, 35, ${fragment.life * 0.52})`
          ctx.fillRect(fragment.x, fragment.y, fragment.size, fragment.size)
        }
        fragments[fragmentWrite++] = fragment
      }
      fragments.length = fragmentWrite
    }

    const CELL = 6
    const heatAtX = (x: number) => {
      const f = x / CELL
      const i = Math.max(0, Math.min(fire.length - 2, Math.floor(f)))
      const k = Math.max(0, Math.min(1, f - i))
      return {
        heat: fire[i] * (1 - k) + fire[i + 1] * k,
        char: residue[i] * (1 - k) + residue[i + 1] * k,
        surface: fireSurfaceYAtIndex(i) * (1 - k) + fireSurfaceYAtIndex(i + 1) * k,
      }
    }

    /**
     * What a fire leaves behind, drawn for a black screen: the faint line of
     * the ground burned through, pale ash catching the moonlight, and soot on
     * whatever snow lies at its edges. It warms to a dull red where coals are
     * still alive, greys as it cools, and is buried by snow that settles on it.
     */
    const paintScar = (ctx: CanvasRenderingContext2D, dtScale: number) => {
      const n = residue.length
      const wind = stormSignal.wind * stormSignal.mix
      for (let i = 1; i < n - 1; i++) {
        const char = residue[i]
        const nearScar = Math.max(char, residue[i - 1], residue[i + 1])
        if (nearScar < 0.04) continue
        const snow = pitchWorld.drifts[i]
        const x0 = i * CELL
        const ground = groundSurfaceYAtIndex(i, height)
        // Snow deeper than a few pixels hides the scar beneath it.
        const bare = Math.max(0, Math.min(1, 1 - (snow - 1.5) / 3))
        const vis = char * bare
        if (vis > 0.03) {
          const base = ground - snow
          const warm = Math.min(1, fire[i] * 5)
          // The faint line of the ground is burned through here.
          ctx.fillStyle = `rgba(3, 2, 2, ${Math.min(0.75, vis * 0.9).toFixed(3)})`
          ctx.fillRect(x0 - 0.5, base - 2, CELL + 1, 4)

          // Ash lies in drifts and smudges, not evenly.
          const clump = fbm2D(i * 0.19, 7.7, 29.1) * 0.5 + 0.5
          if (clump > 0.42) {
            const a = vis * (clump - 0.42) * 0.16
            ctx.fillStyle = `rgba(${Math.round(150 + warm * 50)}, ${Math.round(146 - warm * 50)}, ${Math.round(140 - warm * 80)}, ${a.toFixed(3)})`
            ctx.beginPath()
            ctx.ellipse(x0 + CELL * 0.5, base - 0.7, CELL * (0.6 + clump * 0.7), 1 + clump * 0.9, 0, 0, Math.PI * 2)
            ctx.fill()
          }
          for (let k = 0; k < 4; k++) {
            if (seeded(i * 7.1 + k * 1.37) > 0.2 + vis * 0.75) continue
            const x = x0 + seeded(i * 3.3 + k * 2.9) * CELL
            const y = base - 0.6 - seeded(i * 1.9 + k * 4.1) * 2.2
            const size = 0.7 + seeded(i * 5.7 + k) * 0.9
            const alpha = vis * (0.09 + seeded(i * 2.3 + k * 3.1) * 0.12)
            ctx.fillStyle = `rgba(${Math.round(150 + warm * 60)}, ${Math.round(146 - warm * 60)}, ${Math.round(140 - warm * 90)}, ${alpha.toFixed(3)})`
            ctx.fillRect(x, y, size, size * 0.7)
          }

          // Burnt stubble: thin stalks with the moon on their tips, tallest
          // where the ground was thickest, leaning the way the wind left them.
          const growth = fuelCap.length === n ? fuelCap[i] : 0.6
          for (let k = 0; k < 2; k++) {
            const r = seeded(i * 9.7 + k * 3.3)
            if (r > 0.25 + growth * 0.6) continue
            const x = x0 + seeded(i * 4.4 + k * 6.1) * CELL
            const tall = (1.6 + seeded(i * 2.7 + k) * 4.6) * (0.5 + growth * 0.7) * Math.min(1, vis * 2.2)
            if (tall < 1) continue
            const lean = (seeded(i * 1.3 + k * 8.9) - 0.5) * 1.6 + wind * 0.5
            ctx.strokeStyle = `rgba(112, 106, 100, ${(vis * 0.30).toFixed(3)})`
            ctx.lineWidth = 0.7
            ctx.beginPath()
            ctx.moveTo(x, base)
            ctx.lineTo(x + lean, base - tall)
            ctx.stroke()
            ctx.fillStyle = `rgba(170, 166, 160, ${(vis * 0.22).toFixed(3)})`
            ctx.fillRect(x + lean - 0.4, base - tall - 0.4, 0.9, 0.9)
          }

          // Now and then a fleck of ash lifts off on the air.
          if (ash.length < 40 && Math.random() < (0.0008 + Math.abs(wind) * 0.004) * vis * dtScale) {
            ash.push({ x: x0 + Math.random() * CELL, y: base - 1, vx: (Math.random() - 0.5) * 0.12 + wind * 0.35, vy: -(0.06 + Math.random() * 0.12), life: 1, seed: Math.random() * 100 })
          }
        }
        if (snow > 1.2) {
          // Soot settles on the snow beside the burn, thinning away from it.
          const soot = nearScar * Math.min(1, snow / 5)
          const top = snowSurfaceYAtIndex(i, height)
          for (let k = 0; k < 3; k++) {
            if (seeded(i * 4.7 + k * 2.21) > soot * 1.2) continue
            const x = x0 + seeded(i * 6.1 + k * 1.7) * CELL
            const y = top + 0.4 + seeded(i * 8.3 + k * 0.9) * Math.min(5, snow * 0.4)
            ctx.fillStyle = `rgba(24, 20, 18, ${Math.min(0.55, soot * (0.25 + seeded(i + k * 9.1) * 0.3)).toFixed(3)})`
            ctx.fillRect(x, y, 1.1, 0.9)
          }
        }
      }

    }

    /** Ash lifting off the scar: it moves, so it's drawn every frame. */
    const drawAsh = (t: number, dtScale: number) => {
      let write = 0
      for (const fleck of ash) {
        fleck.x += (fleck.vx + fbm2D(t * 0.4, fleck.seed, 8.8) * 0.08) * dtScale
        fleck.y += fleck.vy * dtScale
        fleck.vy *= 1 - 0.005 * dtScale
        fleck.life -= (0.006 + rainMix * 0.03) * dtScale
        if (fleck.life <= 0) continue
        ctx.fillStyle = `rgba(176, 172, 166, ${(Math.sin(Math.PI * fleck.life) * 0.22).toFixed(3)})`
        ctx.fillRect(fleck.x, fleck.y, 1, 0.8)
        ash[write++] = fleck
      }
      ash.length = write
    }

    // The scar barely changes from one moment to the next, but painting it is
    // a lot of small strokes per cell: paint it into its own canvas twice a
    // second and copy that in each frame (it used to cost more than the
    // flames, for as long as a fire took to cool).
    const SCAR_REPAINT_MS = 500
    let scarCanvas: HTMLCanvasElement | null = null
    let scarPaintedAt = Number.NEGATIVE_INFINITY
    let scarCarry = 0
    const drawScar = (time: number, dtScale: number) => {
      const pixelW = canvas.width
      const pixelH = canvas.height
      if (!scarCanvas) scarCanvas = document.createElement('canvas')
      const resized = scarCanvas.width !== pixelW || scarCanvas.height !== pixelH
      scarCarry += dtScale
      if (resized || time - scarPaintedAt >= SCAR_REPAINT_MS) {
        if (resized) {
          scarCanvas.width = pixelW
          scarCanvas.height = pixelH
        }
        const scarCtx = scarCanvas.getContext('2d')
        if (scarCtx) {
          scarCtx.setTransform(1, 0, 0, 1, 0, 0)
          scarCtx.clearRect(0, 0, pixelW, pixelH)
          scarCtx.setTransform(pixelW / width, 0, 0, pixelH / height, 0, 0)
          paintScar(scarCtx, scarCarry)
        }
        scarPaintedAt = time
        scarCarry = 0
      }
      ctx.drawImage(scarCanvas, 0, 0, width, height)
    }

    /**
     * The fire, drawn for a black screen: a warm glow pooled on the ground,
     * irregular tongues of flame that sway and lick and part, embers lifting
     * into the dark, and patchy coals where it has burned down. Additive light
     * throughout, so overlapping flames brighten instead of stacking shapes.
     */
    const drawFlames = (t: number, dt: number) => {
      const n = fire.length
      if (n < 3) return

      // Until the fireball lands, what's on the ground is still the old fire.
      const local = (!activeRef.current || fireballIncoming()) && !emberPurgeActive
      if (local) {
        drawScar(t * 1000, dt / 16.67)
        drawAsh(t, dt / 16.67)
      }
      localMix += ((local ? 1 : 0) - localMix) * (1 - Math.exp(-dt / (local ? 40_000 : 900)))
      const held = 1 - localMix

      // Burned ground: a dark scorch under everything.
      for (let i = 1; i < n - 1; i += 2) {
        if (local) break
        const char = residue[i]
        if (char < 0.05) continue
        const x = Math.min(width, i * CELL)
        ctx.beginPath()
        ctx.ellipse(x, fireSurfaceYAtIndex(i) + 1.6, 7 + char * 4, 2 + char * 2.2, 0, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(14, 7, 6, ${Math.min(0.4, 0.08 + char * 0.24)})`
        ctx.fill()
      }

      ctx.save()
      ctx.globalCompositeOperation = 'lighter'

      // 1. Glow pooled on the ground, breathing slowly.
      let front = 0
      for (let i = 1; i < n - 1; i += 3) {
        const heat = fire[i]
        const char = residue[i]
        // Out in the world only the live fire lights the ground; a cooling scar doesn't glow.
        const warmth = heat + Math.max(0, char - 0.1) * 0.3 * held
        if (warmth < 0.02) continue
        front += Math.max(0, heat - char * 0.18)
        const x = Math.min(width, i * CELL)
        const y = fireSurfaceYAtIndex(i)
        const breathe = 0.82 + 0.18 * fbm2D(t * 0.6, i * 0.11, 9.1)
        const reach = 12 + warmth * 46
        ctx.save()
        ctx.translate(x, y - 1)
        ctx.scale(1, 0.5)
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, reach)
        glow.addColorStop(0, `rgba(255, 120, 46, ${Math.min(0.16, warmth * 0.16 * breathe).toFixed(4)})`)
        glow.addColorStop(0.5, `rgba(190, 60, 22, ${Math.min(0.06, warmth * 0.05 * breathe).toFixed(4)})`)
        glow.addColorStop(1, 'rgba(120, 30, 10, 0)')
        ctx.fillStyle = glow
        ctx.fillRect(-reach, -reach, reach * 2, reach * 2)
        ctx.restore()
      }

      // 2. Coals: where it has burned down, glowing in patches that wander.
      for (let i = 1; i < n - 1; i++) {
        const char = residue[i]
        const heat = fire[i]
        if (char < 0.1 || heat > 0.3) continue
        const vein = fbm2D(i * 0.21, t * 0.12, 33.3) * 0.5 + 0.5
        // Coals go out with the heat that is left, not with the scar.
        const glow = (char * held + Math.min(char, heat * 4) * localMix) * (0.12 + Math.max(0, vein - 0.3) * 1.8)
        if (glow < 0.03 || seeded(i * 5.3) < 0.3) continue
        const x = Math.min(width, i * CELL) + (seeded(i * 13) - 0.5) * 9
        const size = 0.6 + seeded(i * 2.9) * 1.1
        const y = fireSurfaceYAtIndex(i) - 0.5
        ctx.fillStyle = `rgba(255, ${Math.round(70 + glow * 90)}, 30, ${Math.min(0.7, glow * 1.1).toFixed(3)})`
        ctx.beginPath()
        ctx.ellipse(x, y, (1 + glow * 3) * size, (0.55 + glow * 0.8) * size, 0, 0, Math.PI * 2)
        ctx.fill()
      }

      // 3. Flames: tongues at uneven spacing, each with its own height and sway.
      const spacing = 7
      const count = Math.ceil(width / spacing)
      for (let k = 0; k < count; k++) {
        const drift = fbm2D(t * 0.35, k * 0.9, 51.7) * 3
        const x = (k + seeded(k * 3.1) * 0.9) * spacing + drift
        const { heat, char, surface } = heatAtX(x)
        // Smouldering ground still throws up the odd small flame.
        const smoulder = char > 0.2 ? char * 0.09 * held + Math.min(heat * 0.8, char * 0.09) * localMix : 0
        const live = Math.max(heat - char * 0.18, smoulder)
        if (live < 0.02) continue
        // Flames gather in clumps with gaps between, which drift slowly along.
        const clump = fbm2D(x * 0.018 + 3.1, t * 0.12, 4.4) * 0.5 + 0.5
        if (clump < 0.32 && live < 0.3) continue
        // Height: the clump, a slow swell, and a fast individual flicker.
        const swell = fbm2D(x * 0.012, t * 0.5, 12.9) * 0.5 + 0.5
        const flicker = fbm2D(t * 3.1 + k * 0.37, k * 1.3, 77.1) * 0.5 + 0.5
        const h = (3 + live * 44) * (0.3 + clump * 1.1) * (0.35 + swell * 0.7) * (0.45 + flicker * 0.9)
        if (h < 2.5) continue
        const w = (1.8 + live * 4.2) * (0.7 + seeded(k * 7.3) * 0.6)
        const lean = (fbm2D(t * 0.8, k * 0.23, 5.5) * 0.5 + 0.18) * h * 0.45
        const y = surface + 0.5
        const strength = Math.min(1, 0.3 + live * 1.6)

        const body = ctx.createLinearGradient(0, y, 0, y - h)
        body.addColorStop(0, `rgba(255, 190, 110, ${(0.30 * strength).toFixed(3)})`)
        body.addColorStop(0.35, `rgba(246, 112, 38, ${(0.24 * strength).toFixed(3)})`)
        body.addColorStop(1, 'rgba(150, 34, 12, 0)')
        ctx.fillStyle = body
        ctx.beginPath()
        ctx.moveTo(x - w, y)
        ctx.bezierCurveTo(x - w * 1.15, y - h * 0.35, x + lean * 0.35 - w * 0.45, y - h * 0.72, x + lean, y - h)
        ctx.bezierCurveTo(x + lean * 0.35 + w * 0.45, y - h * 0.72, x + w * 1.15, y - h * 0.35, x + w, y)
        ctx.closePath()
        ctx.fill()

        // A small bright heart low in the flame.
        if (live > 0.14) {
          const ch = h * 0.42
          const cw = w * 0.45
          ctx.fillStyle = `rgba(255, 226, 168, ${(0.16 * strength).toFixed(3)})`
          ctx.beginPath()
          ctx.moveTo(x - cw, y)
          ctx.quadraticCurveTo(x - cw, y - ch * 0.6, x + lean * 0.3, y - ch)
          ctx.quadraticCurveTo(x + cw, y - ch * 0.6, x + cw, y)
          ctx.closePath()
          ctx.fill()
        }

        // Now and then a tip tears off and rises on its own.
        if (flicker > 0.78 && live > 0.12) {
          const lift = (flicker - 0.78) / 0.22
          ctx.fillStyle = `rgba(250, 120, 44, ${(0.18 * strength * (1 - lift)).toFixed(3)})`
          ctx.beginPath()
          ctx.ellipse(x + lean * 1.2, y - h - 2 - lift * h * 0.5, w * 0.35, w * 0.6, 0, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      // 4. Embers: lift off in proportion to the live flame front, drift, and wink out.
      const dtScale = dt / 16.67
      const want = front * 0.05 * dtScale
      let spawn = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0)
      while (spawn-- > 0 && motes.length < 140) {
        const i = 1 + Math.floor(Math.random() * (n - 2))
        if (fire[i] - residue[i] * 0.18 < 0.08) continue
        motes.push({
          x: i * CELL + (Math.random() - 0.5) * CELL,
          y: fireSurfaceYAtIndex(i) - 4 - Math.random() * 6,
          vx: (Math.random() - 0.4) * 0.25,
          vy: -(0.35 + Math.random() * 0.55),
          life: 1,
          size: 0.7 + Math.random() * 0.9,
          seed: Math.random() * 100,
        })
      }
      let write = 0
      for (const mote of motes) {
        mote.x += (mote.vx + fbm2D(t * 0.7, mote.seed, 3.3) * 0.25) * dtScale
        mote.y += mote.vy * dtScale
        mote.vy *= 1 - 0.004 * dtScale
        mote.life -= (0.006 + rainMix * 0.02 + snowMix * 0.012) * dtScale
        if (mote.life <= 0) continue
        const wink = 0.6 + 0.4 * Math.sin(t * 9 + mote.seed)
        ctx.fillStyle = `rgba(255, ${Math.round(120 + mote.life * 80)}, 60, ${(mote.life * 0.7 * wink).toFixed(3)})`
        ctx.fillRect(mote.x, mote.y, mote.size, mote.size)
        motes[write++] = mote
      }
      motes.length = write

      ctx.restore()
    }

    const drawFire = (time: number, dt: number, render: boolean) => {
      if (
        !hasIgnited &&
        !impacted &&
        meteorStartedAt < 0 &&
        sparks.length === 0 &&
        steam.length === 0 &&
        smoke.length === 0
      ) return

      const t = time * 0.001

      if (render) drawFlames(t, dt)

      const dtScale = dt / 16.67

      let sparkWrite = 0
      for (let sparkRead = 0; sparkRead < sparks.length; sparkRead++) {
        const particle = sparks[sparkRead]
        if (particle.life <= 0) continue
        particle.x += particle.vx * dtScale
        particle.y += particle.vy * dtScale
        particle.vy += 0.018 * dtScale
        particle.life -= 0.015 * dtScale
        if (particle.life <= 0) continue

        if (render) {
          ctx.fillStyle = `rgba(241, 121, 46, ${particle.life * 0.72})`
          ctx.fillRect(particle.x, particle.y, particle.size, particle.size)
        }
        sparks[sparkWrite++] = particle
      }
      sparks.length = sparkWrite

      let steamWrite = 0
      for (let steamRead = 0; steamRead < steam.length; steamRead++) {
        const plume = steam[steamRead]
        if (plume.life <= 0) continue
        plume.x += plume.vx * dtScale
        plume.y += plume.vy * dtScale
        plume.vx += Math.sin(t * 2.2 + plume.y * 0.03) * 0.002
        plume.life -= 0.0065 * dtScale
        if (plume.life <= 0) continue

        if (render) {
          ctx.beginPath()
          ctx.ellipse(plume.x, plume.y, plume.size, plume.size * 0.42, 0, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(188, 193, 198, ${plume.life * plume.opacity})`
          ctx.fill()
        }
        steam[steamWrite++] = plume
      }
      steam.length = steamWrite

      let smokeWrite = 0
      for (let smokeRead = 0; smokeRead < smoke.length; smokeRead++) {
        const plume = smoke[smokeRead]
        if (plume.life <= 0) continue
        plume.x += plume.vx * dtScale
        plume.y += plume.vy * dtScale
        plume.vx += Math.sin(t * 1.6 + plume.y * 0.02) * 0.0015
        plume.life -= 0.0048 * dtScale
        if (plume.life <= 0) continue

        if (render) {
          ctx.beginPath()
          ctx.ellipse(plume.x, plume.y, plume.size, plume.size * 0.58, 0, 0, Math.PI * 2)
          // Under rain the smoke goes pale: more steam than smoke.
          const pale = Math.min(1, rainMix * 1.2 + snowMix * 0.5)
          ctx.fillStyle = `rgba(${Math.round(70 + pale * 100)}, ${Math.round(62 + pale * 110)}, ${Math.round(58 + pale * 118)}, ${(plume.life * (0.040 + pale * 0.022)).toFixed(4)})`
          ctx.fill()
        }
        smoke[smokeWrite++] = plume
      }
      smoke.length = smokeWrite
    }

    resize()
    syncFireSound()
    let fireCarry = 0
    let lastVisualFrame = 0

    const draw = (time: number) => {
      const dt = Math.min(34, time - last)
      last = time

      // The Ember scene's own takeover answers the weather at once; a fire out
      // in the world feels rain and snow build up and ease off, as they fall.
      const takeover = activeRef.current || emberPurgeActive
      const rainTarget = rainActiveRef.current ? 1 : 0
      const snowTarget = snowActiveRef.current ? 1 : 0
      const rainTau = takeover ? 900 : rainTarget > rainMix ? 7000 : 14000
      const snowTau = takeover ? 900 : snowTarget > snowMix ? 16000 : 20000
      rainMix += (rainTarget - rainMix) * (1 - Math.exp(-dt / rainTau))
      snowMix += (snowTarget - snowMix) * (1 - Math.exp(-dt / snowTau))

      const isActive = activeRef.current
      if (isActive && !wasActive) beginMeteor(time)
      wasActive = isActive

      const externalId = externalMeteorIdRef.current
      if (externalId > 0 && externalId !== lastExternalMeteorId) {
        lastExternalMeteorId = externalId
        beginMeteor(time)
      }

      consumeWorldReset(time)
      consumeLightningStrike()
      syncFireSound()
      fireCarry += dt
      if (fireCarry >= 30) {
        updateFire(time, Math.min(66, fireCarry))
        fireCarry = 0
        // updateFire can be the moment the final invisible heat/char disappears.
        syncFireSound()
      }

      const highMotion = (meteorStartedAt >= 0 && !impacted) || (impacted && time - impactAt < 1_450)
      const hasTransientVisuals = fragments.length > 0 || sparks.length > 0 || steam.length > 0 || smoke.length > 0 || motes.length > 0
      const fullyDormant = !hasIgnited && meteorStartedAt < 0 && !impacted && !emberPurgeActive && !hasTransientVisuals

      if (fullyDormant) {
        // Five lightweight checks per second are enough to catch a new meteor,
        // scene activation, world reset, or lightning strike without burning a
        // display-rate animation loop for hours while Ember is visually absent.
        if (visibleRef.current && lastVisualFrame !== -1) {
          ctx.clearRect(0, 0, width, height)
          lastVisualFrame = -1
        }
        idleTimer = worldClock.setTimeout(() => {
          idleTimer = 0
          raf = requestSceneFrame(draw)
        }, 200)
        return
      }

      // The meteor/impact needs display-rate motion. Persistent fire/char is a
      // slower organic surface and remains visually smooth at ~30 Hz.
      // A cold scar barely changes: repaint it a few times a second, not 30.
      const quietScar = fire.every((heat) => heat === 0) && sparks.length === 0 && steam.length === 0 && smoke.length === 0 && motes.length === 0 && ash.length === 0
      const render = visibleRef.current && (highMotion || time - lastVisualFrame >= (quietScar ? 400 : 30))
      if (render) lastVisualFrame = time
      if (render) ctx.clearRect(0, 0, width, height)
      drawMeteor(time, render)
      drawImpact(time, dt, render)
      drawFire(time, dt, render)

      raf = requestSceneFrame(draw)
    }

    raf = requestSceneFrame(draw)

    window.addEventListener('resize', resize)

    return () => {
      cancelSceneFrame(raf)
      worldClock.clearTimeout(idleTimer)
      realClock.clearTimeout(fireStopTimer)
      window.removeEventListener('resize', resize)
      surface.dispose()
      if (whooshGain && audioCtx) whooshGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05)
      if (fireGain && audioCtx) setContinuousAudioTarget(fireGain.gain, 0, audioCtx.currentTime, 0.18)
      const endingWhooshSource = whooshSource
      const endingWhooshFilter = whooshFilter
      const endingWhooshGain = whooshGain
      const endingFireSource = fireSource
      const endingFireFilter = fireFilter
      const endingFireGain = fireGain
      try { endingWhooshSource?.stop() } catch { /* already finished */ }
      try { endingFireSource?.stop() } catch { /* already finished */ }
      try { hissSource?.stop() } catch { /* already finished */ }
      try { hissSource?.disconnect() } catch { /* harmless */ }
      try { hissFilter?.disconnect() } catch { /* harmless */ }
      try { hissGain?.disconnect() } catch { /* harmless */ }
      disconnectWhoosh(endingWhooshSource, endingWhooshFilter, endingWhooshGain)
      disconnectFire(endingFireSource, endingFireFilter, endingFireGain)
    }
  }, [])

  return (
    <div className="ember-scene">
      <canvas className="scene-canvas" ref={canvasRef} aria-label="Meteor impact and spreading ember fire scene" />
    </div>
  )
}



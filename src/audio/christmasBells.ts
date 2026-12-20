// Far-off church bells at midnight going into Christmas Day (christmas.ts).
//
// A church somewhere over the hills: its big bell counts twelve, slowly, and
// then six bells ring rounds and a little plain hunt, and stop. It's the
// listener's own midnight, so it comes at local time. Heard only: nothing of
// the church is seen.
//
// The bells are made here, not recorded: each one an inharmonic strike (the
// hum, prime, tierce, quint and nominal of a real bell), heard from a long
// way off: dulled, softened by the air, and given back by the hills.
// When they ring: alive/ChristmasBells.tsx. ?test=bells rings them every two minutes.

import { getPitchAudio, getPitchAudioTransientOutput } from './pitchAudio'

/** How long the whole peal lasts, tail included (the recorder keeps its sound seams clear of it). */
export const CHRISTMAS_BELLS_MS = 96_000

// Partials of a church bell, relative to its prime: [ratio, level, decay s].
const PARTIALS = [
  [0.5, 0.42, 9],    // hum
  [1, 0.32, 6],      // prime
  [1.19, 0.4, 5],    // tierce (the minor third that makes a bell sound like a bell)
  [1.5, 0.14, 3],    // quint
  [2, 0.5, 3.5],     // nominal
  [2.51, 0.16, 2],   // superquint
  [3.01, 0.12, 1.4], // octave nominal
] as const

const bellCache = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>()

function bellBuffer(ac: BaseAudioContext, prime: number, seconds: number) {
  let byPitch = bellCache.get(ac)
  if (!byPitch) {
    byPitch = new Map()
    bellCache.set(ac, byPitch)
  }
  const cached = byPitch.get(prime)
  if (cached) return cached
  const rate = ac.sampleRate
  const length = Math.floor(rate * seconds)
  const buffer = ac.createBuffer(1, length, rate)
  const data = buffer.getChannelData(0)
  // Each partial slightly out of tune with itself (a real bell isn't round),
  // which gives the slow beating a struck bell has.
  for (const [ratio, level, decay] of PARTIALS) {
    const f = prime * ratio
    const beat = 0.6 + ratio * 0.35
    // Two turning phasors stand in for sin() (much cheaper over 10 seconds of samples).
    const w1 = 2 * Math.PI * f / rate
    const w2 = 2 * Math.PI * (f + beat) / rate
    const c1 = Math.cos(w1)
    const s1 = Math.sin(w1)
    const c2 = Math.cos(w2)
    const s2 = Math.sin(w2)
    let x1 = 1
    let y1 = 0
    let x2 = Math.cos(1.3)
    let y2 = Math.sin(1.3)
    const fall = Math.exp(-1 / (decay * rate))
    let envelope = level
    for (let i = 0; i < length; i += 1) {
      data[i] += envelope * (y1 + 0.6 * y2) * 0.62
      envelope *= fall
      const nx1 = x1 * c1 - y1 * s1
      y1 = x1 * s1 + y1 * c1
      x1 = nx1
      const nx2 = x2 * c2 - y2 * s2
      y2 = x2 * s2 + y2 * c2
      x2 = nx2
      if (envelope < 1e-5) break
    }
  }
  // The clapper's strike: a short bright knock at the start.
  let seed = Math.floor(prime * 17) | 1
  for (let i = 0; i < rate * 0.03; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    data[i] += ((seed / 0x7fffffff) * 2 - 1) * 0.25 * Math.exp(-i / (rate * 0.006))
  }
  let peak = 0
  for (let i = 0; i < length; i += 1) peak = Math.max(peak, Math.abs(data[i]))
  if (peak > 0) for (let i = 0; i < length; i += 1) data[i] /= peak
  byPitch.set(prime, buffer)
  return buffer
}

/** The hills giving it back: a long, dark echo. */
function hillsEcho(ac: BaseAudioContext) {
  const rate = ac.sampleRate
  const length = Math.floor(rate * 3.6)
  const impulse = ac.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel)
    let seed = 7 + channel * 31
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const t = i / rate
      // A gap before the first echo off the hills, then a slow fade.
      const onset = Math.min(1, Math.max(0, (t - 0.08) / 0.25))
      data[i] = ((seed / 0x7fffffff) * 2 - 1) * onset * Math.exp(-t / 1.1)
    }
  }
  const convolver = ac.createConvolver()
  convolver.buffer = impulse
  return convolver
}

/** Plain hunt on six: every bell works its way down to the back and up again. */
function plainHunt(rows: number) {
  let row = [1, 2, 3, 4, 5, 6]
  const out: number[][] = []
  for (let r = 0; r < rows; r += 1) {
    out.push(row)
    const next = [...row]
    const start = r % 2 === 0 ? 0 : 1
    for (let i = start; i + 1 < next.length; i += 2) [next[i], next[i + 1]] = [next[i + 1], next[i]]
    row = next
  }
  return out
}

/** Ring the peal, starting now. False if there's no sound to ring it with yet. */
export function playChristmasBells(soundOn: boolean): boolean {
  if (!soundOn) return false
  const ac = getPitchAudio()
  if (!ac || ac.state !== 'running') return false
  const now = ac.currentTime + 0.05

  const air = ac.createBiquadFilter()
  air.type = 'lowpass'
  air.frequency.value = 1_700
  air.Q.value = 0.4
  const dry = ac.createGain()
  dry.gain.value = 0.55
  const echo = hillsEcho(ac)
  const wet = ac.createGain()
  wet.gain.value = 0.75
  const level = ac.createGain()
  level.gain.value = 0.025
  const pan = ac.createStereoPanner()
  pan.pan.value = -0.3
  air.connect(dry).connect(level)
  air.connect(echo).connect(wet).connect(level)
  level.connect(pan).connect(getPitchAudioTransientOutput(ac))

  const strike = (buffer: AudioBuffer, at: number, gain: number) => {
    const source = ac.createBufferSource()
    const g = ac.createGain()
    source.buffer = buffer
    g.gain.value = gain
    source.connect(g).connect(air)
    source.onended = () => {
      try { source.disconnect() } catch { /* harmless */ }
      try { g.disconnect() } catch { /* harmless */ }
    }
    source.start(now + at)
  }

  // Midnight: the big bell, twelve slow strokes.
  const hour = bellBuffer(ac, 147, 12)
  for (let stroke = 0; stroke < 12; stroke += 1) strike(hour, stroke * 3.1, 1)

  // Then the six: a few rows of rounds, plain hunt down and back, rounds to finish.
  const tenor = 220
  const ratios = [5 / 3, 3 / 2, 4 / 3, 5 / 4, 9 / 8, 1] // treble (1) .. tenor (6)
  const bells = ratios.map((ratio, index) => bellBuffer(ac, tenor * ratio, index > 3 ? 7 : 5))
  const rounds = [1, 2, 3, 4, 5, 6]
  const rows = [...Array(4).fill(rounds), ...plainHunt(12), ...Array(4).fill(rounds)] as number[][]
  const gap = 0.27
  let at = 12 * 3.1 + 2.5
  rows.forEach((row, index) => {
    row.forEach((bell, place) => strike(bells[bell - 1], at + place * gap, bell === 6 ? 0.48 : 0.35 + bell * 0.015))
    // A beat's rest at every handstroke, as real ringers leave.
    at += row.length * gap + (index % 2 === 1 ? gap : 0)
  })

  const lastAt = at + 8
  const sweep = ac.createConstantSource()
  sweep.onended = () => {
    for (const node of [air, dry, echo, wet, level, pan, sweep]) {
      try { node.disconnect() } catch { /* harmless */ }
    }
  }
  sweep.start(now)
  sweep.stop(now + lastAt)
  return true
}

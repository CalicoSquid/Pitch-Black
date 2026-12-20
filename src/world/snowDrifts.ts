import { pitchWorld } from './worldState'

/**
 * The shape snow settles into, and how it leaves again.
 *
 * Drifts are uneven banks: a long swell, skewed so each bank has a gentle
 * windward back and a steeper lee face, with smaller shoulders and dips along
 * it. The pattern belongs to the world (seeded from it, see seedDriftPattern),
 * not to a snowfall, so a second snowfall builds on the same banks, and every
 * slice of a recording builds the same ones.
 */
export const driftPattern = {
  phase: Math.random() * Math.PI * 2,
  /** Which way this world's prevailing wind leans the banks. */
  lean: Math.random() < 0.5 ? -1 : 1,
}

/** Shape the banks from the world's seed: the same world, the same banks. */
export function seedDriftPattern(seed: number) {
  driftPattern.phase = seeded(seed * 0.000917 + 3.1) * Math.PI * 2
  driftPattern.lean = seeded(seed * 0.000533 + 7.7) < 0.5 ? -1 : 1
}

const MINUTE = 60_000

/**
 * Held snow (a sky someone picked, or a long recording) comes in waves rather
 * than one even fall: heavy spells, lighter ones, and every so often a lull
 * when it nearly stops for a few minutes before the next wave comes in.
 * A pure function of the time, so every slice of a recording agrees.
 * 0.12 (a lull: a few flakes) .. 1 (the full fall).
 */
export function heldSnowfallWave(time: number) {
  const t = time / MINUTE
  const w = 0.5 + 0.5 * (
    0.55 * Math.sin((t / 41) * Math.PI * 2 + 0.8) +
    0.3 * Math.sin((t / 17.3) * Math.PI * 2 + 1.7) +
    0.15 * Math.sin((t / 6.1) * Math.PI * 2 + 0.4)
  )
  const x = Math.max(0, Math.min(1, (w - 0.18) / 0.62))
  return 0.12 + 0.88 * x * x * (3 - 2 * x)
}

export function snowDepthCeiling(height: number) {
  return Math.min(52, Math.max(28, height * 0.06))
}

/** The most snow index `index` can hold. `windShift` slides the pattern downwind. */
export function driftCapAt(index: number, ceiling: number, windShift = 0) {
  const { phase, lean } = driftPattern
  const sample = index - windShift
  // Warping the sample along a slow sine skews every bank one way.
  const warped = sample + lean * 13 * Math.sin(sample * 0.040 + phase)
  const broad = Math.sin(warped * 0.040 + phase) * 0.44
  const middle = Math.sin(warped * 0.087 + phase * 1.43 + 1.15) * 0.24
  const long = Math.sin(sample * 0.017 + phase * 0.67 + 2.2) * 0.24
  const shoulders = Math.sin(sample * 0.19 + phase * 2.3) * 0.07 + Math.sin(sample * 0.31 + phase * 3.1) * 0.035
  const swell = 0.78 + 0.22 * Math.sin(sample * 0.011 + phase * 1.9)
  const shaped = Math.max(0, Math.min(1, (0.48 + broad + middle + long + shoulders) * swell))
  const soft = shaped * shaped * (3 - 2 * shaped)
  return 6 + soft * (ceiling - 6)
}

function seeded(seed: number) {
  const n = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return n - Math.floor(n)
}

/** Test only: how many times faster the thaw runs (?thaw=N). */
export const snowTest = { thawSpeed: 1 }

/** Snow lies untouched this long after it stops, then starts to settle away. */
export const THAW_HOLD_SECONDS = 150

/**
 * After a snowfall the drifts settle and fade: about half an hour for a deep
 * bank, and never more than about 42 minutes. Each spot thaws at its own pace, so the last of it lingers in patches.
 * The pace is a slow constant plus a share of the depth, so deep banks sink
 * quickly at first and the thin remains go gently.
 */
export function thawDrifts(seconds: number) {
  const drifts = pitchWorld.drifts
  const water = pitchWorld.water
  const dt = seconds * snowTest.thawSpeed
  let melted = 0
  for (let i = 0; i < drifts.length; i++) {
    const depth = drifts[i]
    if (depth <= 0) continue
    const patchy = 0.5 + seeded(i * 3.17 + 0.4) * 1.0
    const rate = 0.0042 * patchy + depth / 640
    const next = Math.max(0, depth - rate * dt)
    // Some of it soaks in and some sinks away; the rest lies as meltwater,
    // ready to freeze again if the cold comes back.
    if (water.length === drifts.length) water[i] = Math.min(9, water[i] + (depth - next) * 0.035)
    melted += depth - next
    drifts[i] = next
  }
  if (melted > 0) pitchWorld.wetness = Math.min(1, pitchWorld.wetness + melted * 0.000012)
}

/** Test only: fill the drifts to a mature snowfall at once. */
export function buildMatureDrifts(height: number, fill = 0.88) {
  const drifts = pitchWorld.drifts
  const ceiling = snowDepthCeiling(height)
  for (let i = 3; i < drifts.length - 3; i++) {
    drifts[i] = Math.max(drifts[i], driftCapAt(i, ceiling) * fill)
  }
}

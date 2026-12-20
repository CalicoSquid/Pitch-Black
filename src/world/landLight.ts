import { worldClock } from './worldClock'

/**
 * Light that reaches the hidden land. The land is black until something lights
 * it: a lightning strike, a supernova, dawn. Any layer can call lightTheLand();
 * the land layer reads landLightAt() and shows the hills and lake for as long as
 * the light lasts. One shared signal, so every reveal shows the same place.
 */
export type LandLightKind = 'lightning' | 'supernova' | 'flash' | 'dawn' | 'aurora' | 'fireworks'

type Light = { kind: LandLightKind; start: number; power: number }

const lights: Light[] = []

/** How a light rises and falls, 0..1, by age in ms. Returns -1 once it is over. */
function envelope(kind: LandLightKind, age: number) {
  if (kind === 'lightning') {
    // A main flash, a flicker, then a short afterimage (as the storm always drew it).
    if (age > 430) return -1
    const primary = age < 82 ? 1 - age / 82 : 0
    const secondary = age > 96 && age < 228 ? 0.62 * (1 - (age - 96) / 132) : 0
    const afterimage = age > 228 ? 0.16 * (1 - (age - 228) / 202) : 0
    return Math.max(primary, secondary, afterimage)
  }
  if (kind === 'supernova') {
    // Swells over a few seconds, holds, and ebbs slowly.
    if (age > 16_000) return -1
    if (age < 3_000) return age / 3_000
    if (age < 7_000) return 1
    return 1 - (age - 7_000) / 9_000
  }
  // A plain flash: quick rise, half-second fall.
  if (age > 600) return -1
  return age < 60 ? age / 60 : 1 - (age - 60) / 540
}

/**
 * Lights that work out their own brightness every frame (a supernova's bloom,
 * an aurora) hold a level here instead. A held light goes out by itself if
 * its owner stops refreshing it.
 */
const held = new Map<LandLightKind, { level: number; at: number }>()
const HOLD_MS = 600

export function holdLandLight(kind: LandLightKind, level: number) {
  if (level <= 0.001) { held.delete(kind); return }
  held.set(kind, { level, at: worldClock.now() })
}

export function lightTheLand(kind: LandLightKind, power = 1) {
  lights.push({ kind, start: worldClock.now(), power })
}

/** The strongest light on the land right now, and what kind it is. */
export function landLightAt(now: number): { level: number; kind: LandLightKind | null } {
  let level = 0
  let kind: LandLightKind | null = null
  for (let i = lights.length - 1; i >= 0; i--) {
    const value = envelope(lights[i].kind, now - lights[i].start)
    if (value < 0) { lights.splice(i, 1); continue }
    const lit = value * lights[i].power
    if (lit > level) { level = lit; kind = lights[i].kind }
  }
  for (const [heldKind, light] of held) {
    if (now - light.at > HOLD_MS || now < light.at) { held.delete(heldKind); continue }
    if (light.level > level) { level = light.level; kind = heldKind }
  }
  return { level, kind }
}

/** The lake's state, kept by the night-land layer for anything living on it. */
export const lakeSignal = {
  /** 0 open water, 1 frozen over. */
  ice: 0,
}

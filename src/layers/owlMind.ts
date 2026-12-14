import { ambientLanternSignal, ambientTrainSignal } from '../world/ambientLifeSignal'
import { placeBalloon } from '../world/balloonPath'
import { clamp01, seededFrac, shoreTrackY } from '../world/distantLandscape'
import { LIGHTNING_FLASH_EVENT, lightningGroundStrikeSignal } from '../world/lightningSignal'
import { meteorsOnWater } from '../world/meteorReflection'
import { skyBalloons } from '../world/sharedSky'
import { worldClock } from '../world/worldClock'
import { worldBaseY } from '../world/worldState'
import type { OwlEyes } from './owlEyes'

/**
 * What the owl is looking at, and how it feels about it. The owl's head
 * snaps from one thing to the next and holds, the way owls do: a bright
 * meteor, something it is told to watch (the saucer), the train's lamp, a
 * fire balloon, the lantern walker. With nothing to watch it looks at you,
 * glances away once, and does one small owl thing (looks behind itself, a
 * one-eyed squint, or a slow contented blink). Lightning startles it:
 * a squint at the flash, then wide eyes and big pupils, then a slow blink.
 */

export type OwlQuirk = 'turn' | 'squint' | 'slow-blink'

export type OwlMoment = {
  /** Same key for every frame of one sighting. */
  key: string
  id: number
  elapsed: number
  /** The eyes as the event would draw them, before the owl reacts. */
  eyes: OwlEyes
  width: number
  height: number
  /** Something the owl must watch above all else (but a startle). */
  focus?: { x: number; y: number } | null
  /** No quirk while the event has its own business (the abduction). */
  quirks?: boolean
}

type Mind = {
  seenAt: number
  last: number
  strikeVersion: number
  flashSeen: number
  /** Time the owl has actually been seen, at most 100 ms a frame: a
   * lightning flash can stall the page for a moment, and the startle should
   * play out after it, not during it. */
  seen: number
  startleAt: number
  startleX: number | null
  heldX: number
  heldY: number
  heldAt: number
  lookX: number
  lookY: number
}

const minds = new Map<string, Mind>()
let lastFlashAt = Number.NEGATIVE_INFINITY
if (typeof window !== 'undefined') {
  window.addEventListener(LIGHTNING_FLASH_EVENT, () => { lastFlashAt = worldClock.now() })
}

// Clamped, unlike the landscape's smoothStep (which expects 0-1 already).
function smoothStep(value: number) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

const startleListeners = new Set<() => void>()

/** Called whenever a watching owl is startled (the event layer gives it a cry). */
export function onOwlStartle(listener: () => void) {
  startleListeners.add(listener)
  return () => { startleListeners.delete(listener) }
}

const STARTLE_MS = 2_700
const SNAP_MS = 85

export function owlQuirk(id: number): OwlQuirk {
  const pick = Math.abs(Math.floor(id)) % 3
  return pick === 0 ? 'turn' : pick === 1 ? 'squint' : 'slow-blink'
}

function mindFor(key: string, now: number) {
  let mind = minds.get(key)
  if (!mind) {
    for (const [k, m] of minds) if (now - m.seenAt > 60_000) minds.delete(k)
    mind = {
      seenAt: now,
      last: now,
      strikeVersion: lightningGroundStrikeSignal.version,
      flashSeen: lastFlashAt,
      seen: 0,
      startleAt: Number.NEGATIVE_INFINITY,
      startleX: null,
      heldX: 0,
      heldY: 0,
      heldAt: now,
      lookX: 0,
      lookY: 0,
    }
    minds.set(key, mind)
  }
  return mind
}

type Target = { x: number; y: number }

function watching(moment: OwlMoment, now: number): Target | null {
  const { width, height, eyes } = moment
  if (moment.focus) return moment.focus

  // A bright meteor beats everything.
  let meteor: Target | null = null
  let brightest = 0.25
  for (const m of meteorsOnWater(now)) {
    if (m.alpha > brightest) { brightest = m.alpha; meteor = { x: m.x, y: m.y } }
  }
  if (meteor) return meteor

  const train = ambientTrainSignal
  if (train.active && train.alpha > 0.2) return { x: train.x, y: shoreTrackY(train.x, width, height) }

  // The nearest fire balloon in the sky.
  let balloon: Target | null = null
  let nearest = Number.POSITIVE_INFINITY
  for (const b of skyBalloons) {
    const age = now - b.born
    if (age < 2_500 || age > b.life * 0.9) continue
    const at = placeBalloon(b, now, width, height)
    if (at.y > height || at.x < 0 || at.x > width) continue
    const d = Math.hypot(at.x - eyes.x, at.y - eyes.y)
    if (d < nearest) { nearest = d; balloon = { x: at.x, y: at.y } }
  }
  if (balloon) return balloon

  const walker = ambientLanternSignal
  if (walker.active && walker.alpha > 0.3) return { x: walker.x, y: worldBaseY(height) - 20 }
  return null
}

/** Idle: mostly at you, one glance away partway through. */
function idleGaze(id: number, elapsed: number) {
  const glance = smoothStep((elapsed - 3_350) / 120) * (1 - smoothStep((elapsed - 4_900) / 120))
  const side = seededFrac(id * 7.3 + 1.1) < 0.5 ? -1 : 1
  return { x: glance * side * (0.45 + seededFrac(id * 3.1) * 0.3), y: glance * (seededFrac(id * 5.7) - 0.6) * 0.5 }
}

export function owlReacts(moment: OwlMoment): OwlEyes {
  const now = worldClock.now()
  const mind = mindFor(moment.key, now)
  const dt = Math.max(0, Math.min(100, now - mind.last))
  mind.last = now
  mind.seenAt = now
  mind.seen += dt
  const { eyes, width, height, elapsed } = moment

  // Lightning: a strike anywhere, or a flash while it is watching.
  if (lightningGroundStrikeSignal.version !== mind.strikeVersion) {
    mind.strikeVersion = lightningGroundStrikeSignal.version
    mind.flashSeen = lastFlashAt
    mind.startleAt = mind.seen
    mind.startleX = lightningGroundStrikeSignal.x
    startleListeners.forEach((listener) => listener())
  } else if (lastFlashAt !== mind.flashSeen) {
    mind.flashSeen = lastFlashAt
    if (mind.seen - mind.startleAt > STARTLE_MS) {
      mind.startleAt = mind.seen
      mind.startleX = null
      startleListeners.forEach((listener) => listener())
    }
  }
  const since = mind.seen - mind.startleAt
  const startled = since >= 0 && since < STARTLE_MS

  // Where to look, as -1..1 from the owl.
  let goalX: number
  let goalY: number
  const target = startled && mind.startleX !== null
    ? { x: mind.startleX, y: worldBaseY(height) }
    : startled ? null : watching(moment, now)
  if (target) {
    goalX = Math.max(-1, Math.min(1, (target.x - eyes.x) / (width * 0.28)))
    goalY = Math.max(-1, Math.min(1, (target.y - eyes.y) / (height * 0.3)))
  } else if (startled) {
    goalX = 0
    goalY = 0
  } else {
    const idle = idleGaze(moment.id, elapsed)
    goalX = idle.x
    goalY = idle.y
  }

  // The head snaps to a new place and holds; small drifts follow smoothly.
  const jump = Math.hypot(goalX - mind.heldX, goalY - mind.heldY)
  if (jump > 0.16 && now - mind.heldAt > 320) {
    mind.heldX = goalX
    mind.heldY = goalY
    mind.heldAt = now
  } else if (jump <= 0.16) {
    mind.heldX += (goalX - mind.heldX) * (1 - Math.exp(-dt / 600))
    mind.heldY += (goalY - mind.heldY) * (1 - Math.exp(-dt / 600))
  }
  const snap = 1 - Math.exp(-dt / SNAP_MS)
  mind.lookX += (mind.heldX - mind.lookX) * snap
  mind.lookY += (mind.heldY - mind.lookY) * snap

  let openLeft = eyes.openLeft
  let openRight = eyes.openRight
  let wide = 0
  let turn = mind.lookX * 0.22

  if (startled) {
    // Squint at the flash, eyes wide after, then a slow blink to settle.
    const squint = since < 240 ? 0.42 : 1
    wide = smoothStep((since - 180) / 140) * (1 - smoothStep((since - 1_500) / 700))
    const blink = since > 2_000 ? Math.sin(Math.PI * clamp01((since - 2_000) / 640)) * 0.8 : 0
    openLeft *= squint * (1 - blink)
    openRight *= squint * (1 - blink)
  } else if (!target && moment.quirks !== false) {
    const quirk = owlQuirk(moment.id)
    if (quirk === 'turn') {
      // Looks behind itself, holds, comes back.
      const around = smoothStep((elapsed - 5_600) / 260) * (1 - smoothStep((elapsed - 6_850) / 300))
      const side = seededFrac(moment.id * 2.9) < 0.5 ? -1 : 1
      turn += side * around * 0.94
    } else if (quirk === 'squint') {
      const sus = smoothStep((elapsed - 5_400) / 220) * (1 - smoothStep((elapsed - 6_900) / 260))
      if (seededFrac(moment.id * 4.4) < 0.5) openLeft *= 1 - sus * 0.6
      else openRight *= 1 - sus * 0.6
    } else {
      const slow = Math.sin(Math.PI * clamp01((elapsed - 5_500) / 1_500))
      openLeft *= 1 - slow * 0.82
      openRight *= 1 - slow * 0.8
    }
  }

  return {
    ...eyes,
    x: eyes.x + mind.lookX * eyes.spacing * 0.14,
    y: eyes.y + mind.lookY * eyes.spacing * 0.1,
    openLeft,
    openRight,
    wide,
    pupil: 0.2 + wide * 0.8,
    lookX: mind.lookX,
    lookY: mind.lookY,
    turn,
  }
}

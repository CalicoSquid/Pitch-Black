// Which world is this? A seed and the moment it began.
//
// A visitor's first visit makes a random seed and keeps it, with its start
// moment, in localStorage. That pair is their world: the plan works out
// everything else, including what happened while the tab was closed.
//
// ?night= opens someone else's world without touching the visitor's own:
//   ?night=412           house world 412. Every house world began at
//                        HOUSE_EPOCH, so everyone who opens it sees the same sky
//                        at the same moment (the 24/7 stream plays ?night=1).
//   ?night=412-mj4k2x1a  a person's own world: seed, then the moment it began
//                        (base 36 milliseconds). This is what sharing makes.
//
// ?seed=N (for recordings and tests) opens world N starting at the clock's
// start time instead.

import { worldClock } from './worldClock'
import { createWorldPlan, type WorldPlan, type WorldSeed } from './worldPlan'

const WORLD_STORAGE_KEY = 'this-quiet-world-world-v1'
// The per-device schedules this replaces. Removed on first load.
const RETIRED_STORAGE_KEYS = [
  'this-quiet-world-alive-timeline-v1',
  'this-quiet-world-alive-hero-events-v1',
  'this-quiet-world-alive-life-events-v4',
]

function randomSeed() {
  const values = new Uint32Array(1)
  globalThis.crypto.getRandomValues(values)
  return values[0]
}

function readSavedWorld(): WorldSeed | null {
  try {
    const raw = window.localStorage.getItem(WORLD_STORAGE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as Partial<WorldSeed & { version: number }>
    if (saved.version !== 1) return null
    if (typeof saved.seed !== 'number' || !Number.isInteger(saved.seed) || saved.seed < 0 || saved.seed > 0xffffffff) return null
    if (typeof saved.epoch !== 'number' || !Number.isFinite(saved.epoch)) return null
    // A world from the future (clock changed) starts again rather than waiting.
    if (saved.epoch > worldClock.wallNow() + 60_000) return null
    return { seed: saved.seed, epoch: saved.epoch }
  } catch {
    return null
  }
}

/** When every house world began. */
export const HOUSE_EPOCH = Date.UTC(2026, 0, 1)

const MAX_SEED = 0xffffffff

/** Reads a ?night= value. Null when it isn't one. */
export function parseNight(value: string): WorldSeed | null {
  const match = /^(\d{1,10})(?:-([0-9a-z]{1,10}))?$/.exec(value.trim().toLowerCase())
  if (!match) return null
  const seed = Number(match[1])
  if (seed > MAX_SEED) return null
  if (match[2] === undefined) return { seed, epoch: HOUSE_EPOCH }
  const epoch = parseInt(match[2], 36)
  if (!Number.isSafeInteger(epoch) || epoch < HOUSE_EPOCH) return null
  return { seed, epoch }
}

/** The ?night= value that opens this world. */
export function nightValue({ seed, epoch }: WorldSeed) {
  return epoch === HOUSE_EPOCH ? String(seed) : `${seed}-${Math.round(epoch).toString(36)}`
}

/** A link that opens this world at whatever moment it's opened. */
export function nightLink(world: WorldSeed = getWorldPlan()) {
  const origin = typeof window === 'undefined' ? 'https://thisquiet.world' : window.location.origin
  return `${origin}/?night=${nightValue(world)}`
}

let visitorsOwn = true

/** False when a ?night= or ?seed= world is open: someone else's night, or a recording. */
export function isVisitorsOwnWorld() {
  getWorldPlan()
  return visitorsOwn
}

export function loadWorldSeed(): WorldSeed {
  if (typeof window === 'undefined') return { seed: 0, epoch: worldClock.wallNow() }

  const params = new URLSearchParams(window.location?.search ?? '')
  const night = parseNight(params.get('night') ?? '')
  // A world from the future (a mistyped link) isn't one yet.
  if (night && night.epoch <= worldClock.wallNow() + 60_000) {
    visitorsOwn = false
    return night
  }
  const requested = params.get('seed')
  if (requested !== null && /^\d{1,10}$/.test(requested) && Number(requested) <= MAX_SEED) {
    visitorsOwn = false
    return { seed: Number(requested), epoch: worldClock.wallNow() }
  }

  const saved = readSavedWorld()
  if (saved) return saved

  // Whole milliseconds, so the world's night link opens exactly this world.
  const world = { seed: randomSeed(), epoch: Math.round(worldClock.wallNow()) }
  try {
    window.localStorage.setItem(WORLD_STORAGE_KEY, JSON.stringify({ version: 1, ...world }))
    for (const key of RETIRED_STORAGE_KEYS) window.localStorage.removeItem(key)
  } catch {
    // Storage blocked: the world still runs, it just won't be the same one next visit.
  }
  return world
}

let plan: WorldPlan | null = null

/** This visitor's world, created once per page. */
export function getWorldPlan(): WorldPlan {
  if (!plan) plan = createWorldPlan(loadWorldSeed())
  return plan
}

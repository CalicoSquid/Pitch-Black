// Which world is this? A seed and the moment it began.
//
// A visitor's first visit makes a random seed and keeps it, with its start
// moment, in localStorage. That pair is their world: the plan works out
// everything else, including what happened while the tab was closed.
//
// ?seed=N (for recordings and tests) opens world N starting at the clock's
// start time instead, without touching the visitor's own saved world.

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

let visitorsOwn = true

/** False when a ?seed=N world is open: someone else's night, or a recording. */
export function isVisitorsOwnWorld() {
  getWorldPlan()
  return visitorsOwn
}

export function loadWorldSeed(): WorldSeed {
  if (typeof window === 'undefined') return { seed: 0, epoch: worldClock.wallNow() }

  const requested = new URLSearchParams(window.location?.search ?? '').get('seed')
  if (requested !== null && /^\d{1,10}$/.test(requested) && Number(requested) <= 0xffffffff) {
    visitorsOwn = false
    return { seed: Number(requested), epoch: worldClock.wallNow() }
  }

  const saved = readSavedWorld()
  if (saved) return saved

  const world = { seed: randomSeed(), epoch: worldClock.wallNow() }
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

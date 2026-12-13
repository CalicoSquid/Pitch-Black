// What this screen actually showed, and when its person was last around.
//
// The morning card lists the moments that really played here (logged as they
// play), so it never claims you saw something the tab was asleep for. It also
// needs to know when the night began: the last tap, key press or return to the
// tab before a long quiet stretch.
//
// Kept per world: a ?seed=N world (recordings, someone else's night) is logged
// in memory only and never touches the visitor's own record.

import { worldClock } from './worldClock'
import { getWorldPlan, isVisitorsOwnWorld } from './worldSeed'

const NIGHT_LOG_STORAGE_KEY = 'this-quiet-world-night-log-v1'
const KEEP = 4 * 24 * 60 * 60_000
const ACTIVE_WRITE_EVERY = 30_000

type NightLog = {
  version: 1
  seed: number
  lastActive: number | null
  played: { id: number; at: number }[]
  lastCard: { from: number; to: number } | null
}

let log: NightLog | null = null
let lastActiveWrite = Number.NEGATIVE_INFINITY

function fresh(seed: number): NightLog {
  return { version: 1, seed, lastActive: null, played: [], lastCard: null }
}

function load(): NightLog {
  if (log) return log
  const seed = getWorldPlan().seed
  log = fresh(seed)
  if (!isVisitorsOwnWorld() || typeof window === 'undefined') return log
  try {
    const raw = window.localStorage.getItem(NIGHT_LOG_STORAGE_KEY)
    if (!raw) return log
    const saved = JSON.parse(raw) as Partial<NightLog>
    if (saved.version !== 1 || saved.seed !== seed) return log
    log = {
      version: 1,
      seed,
      lastActive: typeof saved.lastActive === 'number' && Number.isFinite(saved.lastActive) ? saved.lastActive : null,
      played: Array.isArray(saved.played) ? saved.played.filter((entry) => Number.isFinite(entry?.id) && Number.isFinite(entry?.at)) : [],
      lastCard: saved.lastCard && Number.isFinite(saved.lastCard.from) && Number.isFinite(saved.lastCard.to) ? saved.lastCard : null,
    }
  } catch {
    // A damaged log just means a fresh one.
  }
  return log
}

function save() {
  if (!log || !isVisitorsOwnWorld() || typeof window === 'undefined') return
  const cutoff = worldClock.wallNow() - KEEP
  log.played = log.played.filter((entry) => entry.at >= cutoff)
  try {
    window.localStorage.setItem(NIGHT_LOG_STORAGE_KEY, JSON.stringify(log))
  } catch {
    // Storage blocked: the card still works within this visit.
  }
}

/** A notable moment just played on this screen. */
export function recordSighting(id: number, at: number) {
  const current = load()
  if (current.played.some((entry) => entry.id === id)) return
  current.played.push({ id, at })
  save()
}

export function playedIds(): Set<number> {
  return new Set(load().played.map((entry) => entry.id))
}

export function lastActive(): number | null {
  return load().lastActive
}

/** The person is here. Written at most every 30 s unless `now` matters right away. */
export function markActive(now: number, writeNow = false) {
  const current = load()
  current.lastActive = now
  if (writeNow || now - lastActiveWrite >= ACTIVE_WRITE_EVERY) {
    lastActiveWrite = now
    save()
  }
}

export function rememberCard(from: number, to: number) {
  load().lastCard = { from, to }
  save()
}

export function lastCardSpan() {
  return load().lastCard
}


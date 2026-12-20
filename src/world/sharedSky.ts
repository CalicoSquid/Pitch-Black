import { useEffect } from 'react'
import { realClock, worldClock } from './worldClock'

/**
 * Fire balloons: every other person with the page open right now is a small
 * paper lantern drifting up through your sky, and anyone can send one up for
 * the others to see. Real people only, never faked; an empty sky is normal.
 *
 * The page posts a heartbeat to /api/sky about once a minute, with a random
 * id made fresh for this page load (nothing else is sent or kept). The answer
 * is how many others are here, and any lanterns they sent up just now.
 */

export type Balloon = {
  /** worldClock time it leaves the ground (may be in the future). */
  born: number
  /** 'far': rises from beyond the far shore. 'near': from your own bank. */
  from: 'far' | 'near'
  x: number
  /** Where it starts, as a fraction of the screen height: under your finger
   * when you hold the sky. Otherwise it leaves the ground. */
  y?: number
  seed: number
  life: number
  /** A presence balloon stands for someone here; a release is a one-off. */
  kind: 'here' | 'sent'
}

export const skyBalloons: Balloon[] = []

const HEARTBEAT_MS = 60_000
const SEND_COOLDOWN_MS = 3 * 60_000

function maxAtOnce() {
  return typeof window !== 'undefined' && window.innerWidth < 700 ? 2 : 5
}

export function sendUpBalloon(from: Balloon['from'], kind: Balloon['kind'], delay = 0, x?: number, y?: number) {
  const now = worldClock.now()
  // Drop the ones long gone so the list stays short.
  for (let i = skyBalloons.length - 1; i >= 0; i--) {
    if (now > skyBalloons[i].born + skyBalloons[i].life) skyBalloons.splice(i, 1)
  }
  skyBalloons.push({
    born: now + delay,
    from,
    x: x ?? (from === 'near' ? 0.3 + Math.random() * 0.4 : 0.08 + Math.random() * 0.84),
    y,
    seed: Math.random() * 1000,
    life: from === 'near' ? 150_000 + Math.random() * 40_000 : 120_000 + Math.random() * 50_000,
    kind,
  })
}

function aliveCount(kind: Balloon['kind']) {
  const now = worldClock.now()
  return skyBalloons.filter((b) => b.kind === kind && now < b.born + b.life * 0.85).length
}

function randomId() {
  const bytes = new Uint8Array(10)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('')
}

const session = { id: '', lastSent: Number.NEGATIVE_INFINITY, seen: new Set<number>(), enabled: false }

// Someone else's lantern is on its way: tells listeners when it leaves the ground.
const otherReleaseListeners = new Set<(born: number) => void>()
export function onOtherRelease(listener: (born: number) => void) {
  otherReleaseListeners.add(listener)
  return () => { otherReleaseListeners.delete(listener) }
}

// The first-night introduction: shown once per browser, and skipped for
// anyone who has already sent a lantern themselves.
const INTRO_KEY = 'tqw-lantern-intro'
export function lanternIntroDone() {
  try { return localStorage.getItem(INTRO_KEY) === '1' } catch { return true }
}
export function markLanternIntroDone() {
  try { localStorage.setItem(INTRO_KEY, '1') } catch { /* private mode: nothing kept */ }
}

/**
 * Your first night: one lantern rises from your own shore to show what they
 * are. Only on this screen: it is never sent to anyone, so every lantern the
 * others see is still one a real person chose to send.
 */
export function introduceLantern() {
  sendUpBalloon('near', 'sent', 0)
}

type SkyReply = { others: number; releases: number[]; released: boolean }

async function ask(release: boolean): Promise<SkyReply | null> {
  if (!session.id) {
    // Kept for this tab only, so a reload is not counted twice. It is gone
    // when the tab closes; nothing follows anyone from one visit to the next.
    try {
      session.id = sessionStorage.getItem('tqw-sky-id') ?? randomId()
      sessionStorage.setItem('tqw-sky-id', session.id)
    } catch {
      session.id = randomId()
    }
  }
  try {
    const response = await fetch('/api/sky', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: session.id, release }),
    })
    if (!response.ok) return null
    const reply = await response.json() as SkyReply
    if (typeof reply.others !== 'number' || !Array.isArray(reply.releases)) return null
    return reply
  } catch {
    return null
  }
}

function take(reply: SkyReply) {
  // Keep about one balloon up for each other person here, staggered.
  const wanted = Math.min(maxAtOnce(), Math.max(0, Math.floor(reply.others)))
  const missing = wanted - aliveCount('here')
  for (let i = 0; i < missing; i++) sendUpBalloon('far', 'here', Math.random() * 50_000)
  // Lanterns others just sent up arrive a little later.
  for (const at of reply.releases) {
    if (session.seen.has(at)) continue
    session.seen.add(at)
    if (aliveCount('sent') < maxAtOnce()) {
      const delay = 2_000 + Math.random() * 20_000
      sendUpBalloon('far', 'sent', delay)
      const born = worldClock.now() + delay
      for (const listener of otherReleaseListeners) listener(born)
    }
  }
}

/** Heartbeat while the page is open and visible. */
export function useSharedSky(enabled: boolean) {
  useEffect(() => {
    session.enabled = enabled
    if (!enabled) return
    let cancelled = false
    const beat = async () => {
      if (document.visibilityState !== 'visible') return
      const reply = await ask(false)
      if (reply && !cancelled) take(reply)
    }
    void beat()
    const timer = realClock.setInterval(() => { void beat() }, HEARTBEAT_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void beat() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      realClock.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled])
}

export function canSendLantern() {
  return session.enabled && realClock.now() - session.lastSent > SEND_COOLDOWN_MS
}

/**
 * Send up your own lantern: it rises from your bank, or from under your
 * finger when you hold the sky. The others see it rise from their far shore
 * as usual: only the release is sent, never where you held.
 */
export async function sendLantern(x?: number, y?: number) {
  if (!canSendLantern()) return false
  session.lastSent = realClock.now()
  markLanternIntroDone()
  const held = y !== undefined
  sendUpBalloon('near', 'sent', held ? 0 : 400, x === undefined ? undefined : Math.max(0.06, Math.min(0.94, x)), held ? Math.max(0.12, Math.min(0.98, y)) : undefined)
  const reply = await ask(true)
  if (reply) take(reply)
  return true
}

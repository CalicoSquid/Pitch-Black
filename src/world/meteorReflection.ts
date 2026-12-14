/**
 * The big meteors (the great meteor, shower fireballs) are drawn by the sky
 * layers; the lake is drawn by the land layer. Each big meteor registers how
 * its head and tail move here, so the water can mirror it in step.
 *
 * Times are world-clock milliseconds (worldClock.now()), so recordings line up.
 */

export type MeteorOnWater = {
  /** Screen px of the head, and of a point back along the visible tail. */
  x: number
  y: number
  tailX: number
  tailY: number
  /** 0-1, how bright the meteor is right now. */
  alpha: number
  rgb: readonly [number, number, number]
}

type ReflectedMeteor = {
  key: string
  until: number
  at: (now: number) => MeteorOnWater | null
}

const meteors: ReflectedMeteor[] = []
// Keys already reflected, kept well past their end: the sky layers call
// reflectMeteor on every render, and a meteor registered again after its
// reflection ended would replay on the water with nothing in the sky.
const seen = new Map<string, number>()
const REMEMBER_MS = 10 * 60_000

export function reflectMeteor(key: string, until: number, at: (now: number) => MeteorOnWater | null) {
  if (seen.has(key)) return
  seen.set(key, until + REMEMBER_MS)
  meteors.push({ key, until, at })
}

/** Everything bright enough to show on the water right now. */
export function meteorsOnWater(now: number): MeteorOnWater[] {
  for (let i = meteors.length - 1; i >= 0; i -= 1) {
    if (now > meteors[i].until) meteors.splice(i, 1)
  }
  if (seen.size > 64) {
    for (const [key, forgetAt] of seen) if (now > forgetAt) seen.delete(key)
  }
  const out: MeteorOnWater[] = []
  for (const meteor of meteors) {
    const point = meteor.at(now)
    if (point && point.alpha > 0.01) out.push(point)
  }
  return out
}

/** CSS cubic-bezier(x1, y1, x2, y2) as a function of linear progress 0-1. */
export function cssBezier(x1: number, y1: number, x2: number, y2: number) {
  const coord = (t: number, a: number, b: number) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t
  return (progress: number) => {
    const p = Math.max(0, Math.min(1, progress))
    let lo = 0
    let hi = 1
    for (let i = 0; i < 22; i += 1) {
      const mid = (lo + hi) / 2
      if (coord(mid, x1, x2) < p) lo = mid
      else hi = mid
    }
    return coord((lo + hi) / 2, y1, y2)
  }
}

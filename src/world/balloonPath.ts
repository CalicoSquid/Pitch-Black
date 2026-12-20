import { clamp01, lakeTopY, seededFrac } from './distantLandscape'
import type { Balloon } from './sharedSky'

/**
 * Where a fire balloon is on screen at a given world-clock time. Shared by
 * the balloon layer (which draws it) and the owl (which watches it).
 * kickAt is the last lightning flash: the balloons sway for a moment after.
 */
export function placeBalloon(b: Balloon, now: number, width: number, height: number, kickAt = Number.NEGATIVE_INFINITY) {
  const age = now - b.born
  const p = age / b.life
  const s = Math.max(0.6, Math.min(1.3, height / 1080))
  const lakeTop = lakeTopY(width, height)
  const wind = (seededFrac(b.seed) - 0.35) * width * 0.22
  const wander = Math.sin(age * 0.00031 + b.seed) * 7 * s + Math.sin(age * 0.00087 + b.seed * 2) * 2.5 * s
  const kick = Math.max(0, 1 - (now - kickAt) / 2_600)
  const sway = Math.sin(age * 0.011 + b.seed) * kick * 4 * s
  const rise = Math.pow(clamp01(p), 0.82)
  const fromY = b.y !== undefined ? b.y * height : b.from === 'near' ? height * 0.98 : lakeTop - 1.5 * s
  // One let go high in the sky still climbs, and may leave over the top.
  const toY = Math.min(height * (0.08 + seededFrac(b.seed + 4) * 0.1), fromY - height * 0.14)
  const x = b.x * width + wind * p + wander + sway
  const y = fromY + (toY - fromY) * rise
  const size = b.from === 'near'
    ? s * (3.4 - 2.5 * Math.pow(clamp01(p), 0.6))
    : s * (1.05 - 0.3 * p)
  return { x, y, size, p, age }
}

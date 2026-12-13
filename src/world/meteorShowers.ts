// The real meteor showers, on their real nights. Pure: give it a moment, get
// which shower is falling and how hard.
//
// Peaks are set by the sun's position (solar longitude, J2000), the way the
// International Meteor Organization gives them, so they land on the right
// night every year without a table of dates. Each shower's activity rises and
// falls around its peak as ZHR = peak * 10^(-B * |degrees from peak|): the
// Quadrantids are over in a day, the Perseids build for a week, the Geminids
// climb for days and drop away fast.
//
// What's drawn is a calm version of the real sky: at the Geminid peak about
// one meteor a minute, all streaming out of one point (the radiant), which
// drifts slowly as the night turns.

const DAY = 86_400_000
const HOUR = 3_600_000
const rad = (degrees: number) => (degrees * Math.PI) / 180

export type ShowerId = 'quadrantids' | 'lyrids' | 'perseids' | 'geminids'

export type Shower = {
  id: ShowerId
  /** "the Geminids" */
  name: string
  /** One of them: "a Geminid". */
  one: string
  many: string
  /** Peak, as J2000 solar longitude in degrees. */
  peak: number
  /** Zenithal hourly rate at the peak. */
  zhr: number
  /** How fast activity falls away, per degree, before and after the peak. */
  rise: number
  fall: number
  /** Relative speed across the sky (Geminids 1: slow and graceful; Perseids quick). */
  speed: number
  /** Chance a meteor is a bright fireball. */
  fireball: number
  /** Tint of the head, as rgb. */
  tint: [number, number, number]
}

export const SHOWERS: readonly Shower[] = [
  { id: 'quadrantids', name: 'the Quadrantids', one: 'a Quadrantid', many: 'Quadrantids', peak: 283.15, zhr: 110, rise: 2.5, fall: 2.5, speed: 1.2, fireball: 0.03, tint: [226, 236, 255] },
  { id: 'lyrids', name: 'the Lyrids', one: 'a Lyrid', many: 'Lyrids', peak: 32.32, zhr: 18, rise: 0.6, fall: 0.6, speed: 1.35, fireball: 0.04, tint: [240, 242, 246] },
  { id: 'perseids', name: 'the Perseids', one: 'a Perseid', many: 'Perseids', peak: 140.0, zhr: 100, rise: 0.2, fall: 0.4, speed: 1.55, fireball: 0.05, tint: [232, 246, 240] },
  { id: 'geminids', name: 'the Geminids', one: 'a Geminid', many: 'Geminids', peak: 262.2, zhr: 150, rise: 0.39, fall: 0.81, speed: 1, fireball: 0.04, tint: [250, 244, 226] },
]

export const SHOWER_BY_ID: Record<ShowerId, Shower> = Object.fromEntries(SHOWERS.map((s) => [s.id, s])) as Record<ShowerId, Shower>

/** Meteors drawn per hour, for each unit of real ZHR. A calm version of the sky. */
const SCREEN_PER_ZHR = 0.4
/** Below this many an hour on screen, the shower isn't worth calling a shower. */
const ACTIVE_FROM = 2

/** The sun's apparent longitude (J2000), in degrees. Meeus ch. 25, low precision: good to ~0.01°. */
export function solarLongitude(time: number) {
  const jd = time / DAY + 2440587.5
  const T = (jd - 2451545) / 36525
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T
  const M = rad(357.52911 + 35999.05029 * T - 0.0001537 * T * T)
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M)
    + (0.019993 - 0.000101 * T) * Math.sin(2 * M)
    + 0.000289 * Math.sin(3 * M)
  const omega = rad(125.04 - 1934.136 * T)
  const apparent = L0 + C - 0.00569 - 0.00478 * Math.sin(omega)
  // Of date -> J2000 equinox (precession, ~1.397° a century).
  const j2000 = apparent - 1.397 * T
  return ((j2000 % 360) + 360) % 360
}

/** Signed degrees from a to b, the short way round. */
function degreesFrom(a: number, b: number) {
  return ((b - a + 540) % 360) - 180
}

export type ShowerNow = {
  shower: Shower
  /** Real ZHR at this moment. */
  zhr: number
  /** Meteors an hour on screen. */
  perHour: number
  /** 1 at the peak, falling away either side. */
  strength: number
}

/** The shower falling at this moment, if any (the strongest, should two ever overlap). */
export function showerAt(time: number): ShowerNow | null {
  const sun = solarLongitude(time)
  let best: ShowerNow | null = null
  for (const shower of SHOWERS) {
    const off = degreesFrom(shower.peak, sun)
    const zhr = shower.zhr * 10 ** (-(off < 0 ? shower.rise : shower.fall) * Math.abs(off))
    const perHour = zhr * SCREEN_PER_ZHR
    if (perHour < ACTIVE_FROM) continue
    if (!best || perHour > best.perHour) best = { shower, zhr, perHour, strength: zhr / shower.zhr }
  }
  return best
}

/** When a shower next peaks after `time` (ms), found from the sun's motion. */
export function nextPeak(shower: Shower, time: number) {
  // The sun moves about 0.9856° a day; two refinements land within a minute.
  let at = time + (((shower.peak - solarLongitude(time)) % 360 + 360) % 360) / 0.9856 * DAY
  for (let i = 0; i < 3; i += 1) at += (degreesFrom(solarLongitude(at), shower.peak) / 0.9856) * DAY
  return at
}

/**
 * Where tonight's meteors stream from, in screen percent (x of width, y of
 * height; y may be above the top edge). It wheels slowly with the sky, one
 * slow loop a day, so over a night it drifts across the upper sky.
 */
export function radiantAt(shower: Shower, time: number) {
  const turn = ((time / (24 * HOUR)) % 1) * Math.PI * 2 + shower.peak
  return { x: 50 + 30 * Math.sin(turn), y: 4 + 12 * Math.cos(turn) }
}

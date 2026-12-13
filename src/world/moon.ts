// The real moon, by date. Pure: give it a moment, get tonight's phase.
//
// New and full moons come from Jean Meeus, Astronomical Algorithms (ch. 49):
// the mean lunation plus its main periodic corrections, good to a few minutes.
// (An average month alone drifts up to ~14 hours, enough to put the full moon
// on the wrong night.) Between the month's true new, quarter and full moons the
// phase is interpolated, which keeps the drawn crescent close to the real one.

const DAY = 86_400_000
const SYNODIC_DAYS = 29.530588861
const rad = (degrees: number) => (degrees * Math.PI) / 180

const jdToMs = (jd: number) => (jd - 2440587.5) * DAY
const msToYear = (ms: number) => 1970 + ms / (365.2425 * DAY)

/** The moment of a true phase, in ms: new moon at k, first quarter k + 0.25, full k + 0.5, last quarter k + 0.75. */
export function truePhaseTime(k: number): number {
  const T = k / 1236.85
  const jde = 2451550.09766 + SYNODIC_DAYS * k + 0.00015437 * T ** 2 - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4
  const E = 1 - 0.002516 * T - 0.0000074 * T ** 2
  const M = rad(2.5534 + 29.1053567 * k - 0.0000014 * T ** 2 - 0.00000011 * T ** 3)
  const Mp = rad(201.5643 + 385.81693528 * k + 0.0107582 * T ** 2 + 0.00001238 * T ** 3 - 0.000000058 * T ** 4)
  const F = rad(160.7108 + 390.67050284 * k - 0.0016118 * T ** 2 - 0.00000227 * T ** 3 + 0.000000011 * T ** 4)
  const omega = rad(124.7746 - 1.56375588 * k + 0.0020672 * T ** 2 + 0.00000215 * T ** 3)
  const fraction = Math.round((k - Math.floor(k)) * 4) / 4
  if (fraction === 0.25 || fraction === 0.75) {
    const quarter =
      -0.62801 * Math.sin(Mp)
      + 0.17172 * E * Math.sin(M)
      - 0.01183 * E * Math.sin(Mp + M)
      + 0.00862 * Math.sin(2 * Mp)
      + 0.00804 * Math.sin(2 * F)
      + 0.00454 * E * Math.sin(Mp - M)
      + 0.00204 * E * E * Math.sin(2 * M)
      - 0.0018 * Math.sin(Mp - 2 * F)
      - 0.0007 * Math.sin(Mp + 2 * F)
      - 0.0004 * Math.sin(3 * Mp)
      - 0.00034 * E * Math.sin(2 * Mp - M)
      + 0.00032 * E * Math.sin(M + 2 * F)
      + 0.00032 * E * Math.sin(M - 2 * F)
      - 0.00028 * E * E * Math.sin(Mp + 2 * M)
      + 0.00027 * E * Math.sin(2 * Mp + M)
      - 0.00017 * Math.sin(omega)
    const W = 0.00306 - 0.00038 * E * Math.cos(M) + 0.00026 * Math.cos(Mp)
      - 0.00002 * Math.cos(Mp - M) + 0.00002 * Math.cos(Mp + M) + 0.00002 * Math.cos(2 * F)
    return jdToMs(jde + quarter + (fraction === 0.25 ? W : -W))
  }
  const full = fraction === 0.5
  const c = full
    ? [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209]
    : [-0.4072, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208]
  const correction =
    c[0] * Math.sin(Mp)
    + c[1] * E * Math.sin(M)
    + c[2] * Math.sin(2 * Mp)
    + c[3] * Math.sin(2 * F)
    + c[4] * E * Math.sin(Mp - M)
    + c[5] * E * Math.sin(Mp + M)
    + c[6] * E * E * Math.sin(2 * M)
    - 0.00111 * Math.sin(Mp - 2 * F)
    - 0.00057 * Math.sin(Mp + 2 * F)
    + 0.00056 * E * Math.sin(2 * Mp + M)
    - 0.00042 * Math.sin(3 * Mp)
    + 0.00042 * E * Math.sin(M + 2 * F)
    + 0.00038 * E * Math.sin(M - 2 * F)
    - 0.00024 * E * Math.sin(2 * Mp - M)
    - 0.00017 * Math.sin(omega)
  // Dynamical time runs about a minute ahead of UTC; close enough for a night sky.
  return jdToMs(jde + correction)
}

export type MoonName =
  | 'new moon' | 'waxing crescent' | 'first quarter' | 'waxing gibbous'
  | 'full moon' | 'waning gibbous' | 'last quarter' | 'waning crescent'

export type MoonPhase = {
  /** 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  phase: number
  /** Fraction of the disc lit, 0 to 1. */
  illumination: number
  name: MoonName
  waxing: boolean
  previousNew: number
  full: number
  nextNew: number
}

function lunationAround(time: number) {
  // Meeus counts lunations from the new moon of 6 Jan 2000.
  let k = Math.floor((msToYear(time) - 2000) * 12.3685)
  while (truePhaseTime(k) > time) k -= 1
  while (truePhaseTime(k + 1) <= time) k += 1
  return k
}

function nameFor(phase: number, illumination: number): MoonName {
  // Named as an almanac would: the quarters and the full/new moon get about a
  // day each; everything between is a crescent or gibbous moon.
  const day = 1 / SYNODIC_DAYS
  const near = (target: number) => Math.min(Math.abs(phase - target), 1 - Math.abs(phase - target)) < day * 0.75
  if (near(0) || illumination < 0.01) return 'new moon'
  if (near(0.5) || illumination > 0.99) return 'full moon'
  if (near(0.25)) return 'first quarter'
  if (near(0.75)) return 'last quarter'
  if (phase < 0.25) return 'waxing crescent'
  if (phase < 0.5) return 'waxing gibbous'
  if (phase < 0.75) return 'waning gibbous'
  return 'waning crescent'
}

/** Tonight's moon at a given moment (ms). */
export function moonAt(time: number): MoonPhase {
  const k = lunationAround(time)
  // The month's five true moments; the phase is read off between whichever two
  // the moment falls between.
  const anchors = [0, 0.25, 0.5, 0.75, 1].map((step) => truePhaseTime(k + step))
  const [previousNew, , full, , nextNew] = anchors
  let i = 0
  while (i < 3 && time >= anchors[i + 1]) i += 1
  const phase = (i + (time - anchors[i]) / (anchors[i + 1] - anchors[i])) / 4
  const illumination = (1 - Math.cos(phase * Math.PI * 2)) / 2
  return { phase, illumination, name: nameFor(phase, illumination), waxing: phase < 0.5, previousNew, full, nextNew }
}

// Timezones south of the equator (by region, then single zones). From there the
// moon is seen the other way up: a waxing crescent is lit on the left.
const SOUTHERN_PREFIXES = ['Australia/', 'Antarctica/', 'America/Argentina/']
const SOUTHERN_ZONES = new Set([
  'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Fiji', 'Pacific/Tongatapu', 'Pacific/Apia', 'Pacific/Noumea',
  'Pacific/Efate', 'Pacific/Port_Moresby', 'Pacific/Tahiti', 'Pacific/Rarotonga', 'Pacific/Easter', 'Pacific/Norfolk',
  'America/Sao_Paulo', 'America/Santiago', 'America/Montevideo', 'America/Asuncion', 'America/La_Paz', 'America/Lima',
  'America/Bahia', 'America/Fortaleza', 'America/Recife', 'America/Belem', 'America/Manaus', 'America/Cuiaba',
  'America/Campo_Grande', 'America/Porto_Velho', 'America/Maceio', 'America/Araguaina', 'America/Punta_Arenas',
  'Africa/Johannesburg', 'Africa/Maputo', 'Africa/Harare', 'Africa/Lusaka', 'Africa/Windhoek', 'Africa/Gaborone',
  'Africa/Maseru', 'Africa/Mbabane', 'Africa/Blantyre', 'Africa/Lubumbashi', 'Africa/Luanda', 'Africa/Dar_es_Salaam',
  'Africa/Kigali', 'Africa/Bujumbura', 'Indian/Antananarivo', 'Indian/Mauritius', 'Indian/Reunion', 'Indian/Mayotte',
  'Indian/Comoro', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Dili', 'Atlantic/St_Helena', 'Atlantic/Stanley',
])

/** True when the timezone is south of the equator (best guess; no location asked). */
export function isSouthern(timeZone: string) {
  return SOUTHERN_ZONES.has(timeZone) || SOUTHERN_PREFIXES.some((prefix) => timeZone.startsWith(prefix))
}

/** This visitor's timezone, or '' when the browser won't say. */
export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  } catch {
    return ''
  }
}

/**
 * The lit part of the disc as an outline on the unit circle (y down), as seen
 * from the north: a waxing moon is lit on the right. Turn it around for the south.
 */
export function litOutline(phase: number, samples = 64): Array<[number, number]> {
  const waxing = phase <= 0.5
  const alpha = waxing ? phase * Math.PI * 2 : (1 - phase) * Math.PI * 2
  const left: Array<[number, number]> = []
  const right: Array<[number, number]> = []
  for (let i = 0; i <= samples; i += 1) {
    const y = -1 + (i / samples) * 2
    const half = Math.sqrt(Math.max(0, 1 - y * y))
    if (waxing) {
      left.push([half * Math.cos(alpha), y])
      right.push([half, y])
    } else {
      left.push([-half, y])
      right.push([-half * Math.cos(alpha), y])
    }
  }
  return [...left, ...right.reverse()]
}

// The world as a pure function of a seed and time.
//
// createWorldPlan({ seed, epoch }) works out everything a person would notice
// (the tides, the weather, every owl, train, lantern, aurora and shooting star)
// from the seed alone. Ask it about any moment, in any order, and it always
// gives the same answer: that is what lets a world keep going while the tab is
// closed, lets a recording be rendered twice identically, and lets the morning
// card and YouTube chapters read the night's events straight from the plan.
//
// No DOM, no audio, no clock reads, no Math.random. Times are wall-clock ms.
// Purely decorative randomness (raindrop jitter, snowflake positions) stays in
// the scenes; only what you would notice comes from here.
//
// THE SHAPE OF THE NIGHT
// The world moves in cycles of roughly 80-100 minutes, loosely like sleep:
//   Lively  -> fireflies, crickets, the moon's halo; owls and lanterns
//   Weather -> (about half the cycles) rain or snow rolls in, then clears;
//              or a fireball falls and the ground burns as embers a while
//   Deep    -> very dark and sparse; the only home of the very rare sightings
//   Still   -> mist and the last stars; almost nothing moving
// Each cycle decides its notable moments up front: usually none, sometimes one,
// now and then two. That keeps a night to roughly 2-4 notable moments, so they
// stay worth waking up to hear about. A night with nothing is fine.
//
// Each decision draws from its own seeded stream, so adding a new creature
// later never moves when the train comes.

import type { RareEventKind } from '../layers/RareEventLayers'
import { radiantAt, SHOWER_BY_ID, showerAt, type ShowerId } from './meteorShowers'
import { anySeasonBetween, seasonKey, seasonsAt } from './seasons'

export type AlivePhase = 'calm' | 'rain-front' | 'rain' | 'storm' | 'clearing' | 'cold-front' | 'snow' | 'sleet' | 'thundersnow' | 'ember'
export type Tide = 'lively' | 'weather' | 'deep' | 'still'

export type AmbientLifeEventKind = 'airplane' | 'train' | 'lantern'

export type AmbientLifeEvent = {
  id: number
  kind: AmbientLifeEventKind
  duration?: number
  direction?: number
  startY?: number
  travelY?: number
  startScale?: number
  endScale?: number
  horn?: boolean
  hornDelay?: number
  startedAt?: number
  cancelledAt?: number
  /** Set on a replay from the morning card: same id (so it looks the same), fresh start. */
  replay?: number
}

export type AliveSkyEvent = {
  id: number
  kind: 'shooting-star' | 'meteor-shower' | 'meteor-impact' | 'distant-flash' | 'depth-flash' | 'moon-veil' | 'dry-strike'
  startX?: number
  startY?: number
  travelX?: number
  travelY?: number
  duration?: number
  direction?: number
  count?: number
}

/** One meteor of a real shower (the Geminids...). Screen percent, like the sky events. */
export type ShowerMeteor = {
  shower: ShowerId
  startX: number
  startY: number
  travelX: number
  travelY: number
  duration: number
  /** 0-1: most are faint, a few bright. */
  brightness: number
  fireball: boolean
}

export type WorldSeed = { seed: number; epoch: number }

export type TideSegment = { cycle: number; tide: Tide; startsAt: number; endsAt: number }

export type WeatherSegment = {
  index: number
  phase: AlivePhase
  previousPhase: AlivePhase | null
  nextPhase: AlivePhase
  startsAt: number
  endsAt: number
  weatherSpeed: number
  /** A dry front: lightning lands here (a share of the width) before the rain arrives. */
  strike?: { at: number; x: number }
}

type Timed = { id: number; at: number; endsAt: number }
export type PlannedEvent =
  | Timed & { type: 'sky'; sky: Omit<AliveSkyEvent, 'id'> }
  | Timed & { type: 'halo' }
  | Timed & { type: 'fireflies'; multiplier: number }
  | Timed & { type: 'rare'; rare: RareEventKind }
  | Timed & { type: 'life'; life: Omit<AmbientLifeEvent, 'id'> }
  | Timed & { type: 'meteor'; meteor: ShowerMeteor }

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
/** How far behind the latest question the plan keeps its history (for the morning card). */
const RETAIN = 4 * 24 * HOUR

/** How long each rare event owns the screen (matches RareEventLayers). */
export const RARE_DURATION: Record<RareEventKind, number> = {
  aurora: 94_000,
  'great-meteor': 15_500,
  supernova: 9_000,
  'distant-storm': 72_000,
  'ground-fog': 86_000,
  'impossible-star': 32_000,
  owl: 9_600,
  'owl-army': 8_050,
  'owl-ufo': 21_600,
  // Seasonal (see seasons.ts)
  sleigh: 24_000,
  fireworks: 84_000,
  // Deep snow only (see foxFor)
  'snow-fox': 27_000,
}

export function isHeroKind(kind: RareEventKind) {
  return kind === 'aurora' || kind === 'great-meteor' || kind === 'supernova'
}

/** The moments worth telling someone about in the morning. */
export function isNotable(event: PlannedEvent) {
  if (event.type === 'rare') return event.rare !== 'ground-fog'
  if (event.type === 'life') return event.life.kind !== 'airplane'
  // A real shower's meteors make the card ("14 Geminids") but aren't counted
  // among a night's few notable moments: there are dozens of them.
  return false
}

/** The once-in-many-nights sightings. */
export function isVeryRare(event: PlannedEvent) {
  return event.type === 'rare' && (event.rare === 'aurora' || event.rare === 'supernova' || event.rare === 'owl-ufo')
}

// --- Where each kind of event can happen -----------------------------------
// Shared with the live player, which re-checks them against a manually chosen
// scene (picking rain fixes only the weather; your world's events stay put).

const CLEAR_SKY: ReadonlySet<AlivePhase> = new Set(['calm', 'clearing', 'cold-front', 'snow', 'ember'])
const WET_SKY: ReadonlySet<AlivePhase> = new Set(['rain', 'rain-front', 'cold-front', 'sleet'])

/** A thunderstorm, in rain or in snow: no sightings, no small moments. */
export function isStormy(phase: AlivePhase) {
  return phase === 'storm' || phase === 'thundersnow'
}

/** The calendar's visitors (seasons.ts): out in any weather but a thunderstorm. */
export function isSeasonalKind(kind: RareEventKind) {
  return kind === 'sleigh' || kind === 'fireworks'
}

export function rareFitsPhase(kind: RareEventKind, phase: AlivePhase) {
  if (isHeroKind(kind)) return true
  if (isSeasonalKind(kind)) return !isStormy(phase)
  if (kind === 'snow-fox') return phase === 'snow'
  if (kind === 'impossible-star') return phase === 'calm' || phase === 'clearing' || phase === 'cold-front'
  if (kind === 'ground-fog') return phase === 'clearing' || phase === 'calm'
  return CLEAR_SKY.has(phase) // owls and the distant storm
}

export function lifeFitsPhase(kind: AmbientLifeEventKind, phase: AlivePhase) {
  if (kind === 'airplane') return CLEAR_SKY.has(phase)
  if (kind === 'train') return !isStormy(phase)
  return true
}

/** Clear enough for the moon's halo, fireflies and shooting stars. */
export function isClearSky(phase: AlivePhase) {
  return !isStormy(phase) && !WET_SKY.has(phase)
}

export function skyFitsPhase(kind: AliveSkyEvent['kind'], phase: AlivePhase) {
  if (kind === 'dry-strike') return phase === 'rain-front'
  if (isStormy(phase)) return false
  if (kind === 'moon-veil') return true
  if (kind === 'distant-flash' || kind === 'depth-flash') return WET_SKY.has(phase)
  return !WET_SKY.has(phase) // shooting stars, meteor showers, the impact
}

// --- Seeded randomness ------------------------------------------------------

const Stream = {
  Cycle: 1,
  Weather: 2,
  VeryRare: 3,
  Notable: 4,
  Fog: 5,
  Airplane: 6,
  Micro: 7,
  PhaseVeil: 8,
  Opening: 9,
  Shower: 10,
  // Weather that turns, thundersnow, and dry fronts: their own stream, so
  // they never move the rain and snow a world already had.
  Turn: 11,
  // Which weather tides burn as embers instead: their own stream, so the
  // rest of the world (its trains, owls, showers) stays where it was.
  Ember: 12,
  EmberBlock: 13,
  // Ids of the calendar's events (each season draws from its own stream, see seasonalFor).
  Season: 14,
  Fox: 15,
} as const
type Stream = typeof Stream[keyof typeof Stream]

function mix32(value: number) {
  let x = value | 0
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return (x ^ (x >>> 16)) >>> 0
}

export type Rng = { next: () => number; between: (min: number, max: number) => number; chance: (p: number) => boolean }

/** mulberry32, seeded from (world seed, stream, index): one independent sequence per decision. */
export function rngFor(seed: number, stream: number, index: number): Rng {
  let state = mix32(mix32(seed ^ Math.imul(stream, 0x9e3779b9)) ^ mix32(index + 0x632be5ab))
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, between: (min, max) => min + next() * (max - min), chance: (p) => next() < p }
}

function pickWeighted<T>(rng: Rng, options: readonly (readonly [T, number])[]): T {
  const total = options.reduce((sum, [, weight]) => sum + weight, 0)
  let roll = rng.next() * total
  for (const [value, weight] of options) {
    roll -= weight
    if (roll < 0) return value
  }
  return options[options.length - 1][0]
}

/** Unique, stable ids: the stream in the low bits, the cycle and slot above. */
const eventId = (stream: Stream, cycle: number, slot: number) => (cycle * 1024 + slot) * 16 + stream

// --- Tuning -------------------------------------------------------------------

const TIDE_LENGTH: Record<Tide, [number, number]> = {
  lively: [15 * MINUTE, 25 * MINUTE],
  weather: [20 * MINUTE, 35 * MINUTE],
  deep: [25 * MINUTE, 40 * MINUTE],
  still: [10 * MINUTE, 20 * MINUTE],
}
const WEATHER_CHANCE = 0.55
/** Of weather tides: how often rain turns to snow (or snow to rain) part-way. */
const TURN_CHANCE = 0.2
/** Of snowy tides that don't turn: thunder in the snow. */
const THUNDERSNOW_CHANCE = 0.12
/** Of rainy tides: a dry front, its lightning landing before the rain does. */
const DRY_FRONT_CHANCE = 0.3
/**
 * Ember is one of the world's three elements, with rain and snow: in each block
 * of this many cycles (about nine hours) one weather tide burns as embers
 * instead, so a long night has one or two. Like the rarest sights, it's decided
 * per block, so any cycle can still be built on its own.
 */
const EMBER_BLOCK = 6
/** Of ember tides: rain comes in at the end and puts the fire out. */
const EMBER_DOUSE_CHANCE = 0.4
/**
 * How many notable moments a cycle (about 80 minutes) holds: one to three, so
 * the owl, the train and the lantern each come by three or four times a night
 * and the stranger moments once or twice.
 */
const NOTABLE_COUNT: readonly (readonly [number, number])[] = [[1, 0.35], [2, 0.45], [3, 0.2]]
/**
 * The rarest sights: one in every block of this many cycles (about eight
 * hours), at a cycle in the middle half of the block, so they never fall
 * more than about twelve hours apart: every long night has one, and each
 * kind comes round every three nights or so. Decided per block, not by
 * looking back, so any cycle can still be built on its own.
 */
const RARE_BLOCK = 6
type VeryRareKind = 'aurora' | 'supernova' | 'owl-army' | 'owl-ufo'
const VERY_RARE_KINDS: readonly (readonly [VeryRareKind, number])[] = [['aurora', 1], ['supernova', 1], ['owl-army', 1], ['owl-ufo', 1]]
const VERY_RARE_TIDES: Record<VeryRareKind, readonly Tide[]> = {
  aurora: ['deep'],
  supernova: ['deep'],
  'owl-army': ['lively', 'still'],
  'owl-ufo': ['lively', 'still'],
}
const AIRPLANE_CHANCE = 0.35
/** Of snowy tides: a fox comes hunting along the drifts. With the short snowfalls left out, that's every other snowfall. */
const FOX_CHANCE = 0.6
/** Snow has to have been falling this long: he's only a shape against a deep bank. */
const FOX_SNOW_BEFORE = 7 * MINUTE
/** He arrived in the world on this date; nights before it stay as they were. */
const FOX_FROM = Date.UTC(2026, 11, 23)
/** Night 10 is the 2026 Christmas video: its world waits until that night is over. */
const FOX_FROM_NIGHT_10 = Date.UTC(2026, 11, 26)
const FOG_CHANCE = 0.6

type NotableKind = 'owl' | 'train' | 'lantern' | 'great-meteor' | 'distant-storm' | 'impossible-star'
const NOTABLE_KINDS: readonly (readonly [NotableKind, number])[] = [
  ['owl', 23], ['train', 22], ['lantern', 22], ['distant-storm', 11], ['impossible-star', 11], ['great-meteor', 11],
]
const NOTABLE_TIDES: Record<NotableKind, readonly Tide[]> = {
  owl: ['lively', 'still'],
  lantern: ['lively', 'still'],
  train: ['lively', 'deep', 'still'],
  'distant-storm': ['lively', 'still'],
  'impossible-star': ['deep', 'still'],
  'great-meteor': ['lively', 'deep', 'still'],
}

/** Small moments: how often, and which, in each calm tide. */
const MICRO_GAP: Record<Tide, [number, number]> = {
  lively: [38 * SECOND, 92 * SECOND],
  weather: [38 * SECOND, 92 * SECOND],
  deep: [150 * SECOND, 330 * SECOND],
  still: [80 * SECOND, 180 * SECOND],
}
type MicroKind = 'halo' | 'fireflies' | 'meteor-shower' | 'shooting-star' | 'moon-veil' | 'meteor-impact'
const MICRO_KINDS: Record<'lively' | 'deep' | 'still', readonly (readonly [MicroKind, number])[]> = {
  lively: [['halo', 20], ['fireflies', 17], ['meteor-shower', 18], ['shooting-star', 23], ['moon-veil', 20], ['meteor-impact', 2]],
  deep: [['shooting-star', 45], ['moon-veil', 35], ['halo', 20]],
  still: [['halo', 30], ['moon-veil', 25], ['shooting-star', 30], ['meteor-shower', 15]],
}

// --- The plan -----------------------------------------------------------------

type Cycle = {
  index: number
  startsAt: number
  endsAt: number
  tides: TideSegment[]
  weather: WeatherSegment[]
  events: PlannedEvent[]
}

export function createWorldPlan({ seed, epoch }: WorldSeed) {
  // --- Cycles: tides and weather ---------------------------------------------

  function makeTides(index: number, startsAt: number): TideSegment[] {
    const rng = rngFor(seed, Stream.Cycle, index)
    const opening = index === 0
    // A brand-new world opens with a short lively spell, then weather, so a
    // first visit shows that something is going on.
    const order: Tide[] = opening || rng.chance(WEATHER_CHANCE) ? ['lively', 'weather', 'deep', 'still'] : ['lively', 'deep', 'still']
    const tides: TideSegment[] = []
    let at = startsAt
    for (const tide of order) {
      const [min, max] = opening && tide === 'lively' ? [6 * MINUTE, 10 * MINUTE] : TIDE_LENGTH[tide]
      const endsAt = at + rng.between(min, max)
      tides.push({ cycle: index, tide, startsAt: at, endsAt })
      at = endsAt
    }
    return tides
  }

  /** Whether cycle i has a weather tide: the first draw makeTides makes. */
  function hasWeatherTide(i: number) {
    return i === 0 || rngFor(seed, Stream.Cycle, i).chance(WEATHER_CHANCE)
  }

  /** The one cycle in each block whose weather is embers (never a new world's first). */
  function burnsAsEmbers(index: number) {
    if (index === 0) return false
    const block = Math.floor(index / EMBER_BLOCK)
    const candidates: number[] = []
    for (let i = block * EMBER_BLOCK; i < (block + 1) * EMBER_BLOCK; i += 1) if (i > 0 && hasWeatherTide(i)) candidates.push(i)
    if (candidates.length === 0) return false
    return candidates[Math.floor(rngFor(seed, Stream.EmberBlock, block).next() * candidates.length)] === index
  }

  function makeWeather(index: number, tides: TideSegment[]): Omit<WeatherSegment, 'nextPhase' | 'previousPhase'>[] {
    const out: Omit<WeatherSegment, 'nextPhase' | 'previousPhase'>[] = []
    let slot = 0
    const push = (phase: AlivePhase, startsAt: number, endsAt: number, weatherSpeed = 1) => {
      if (endsAt > startsAt) out.push({ index: index * 16 + slot++, phase, startsAt, endsAt, weatherSpeed })
    }
    const rng = rngFor(seed, Stream.Weather, index)
    const turn = rngFor(seed, Stream.Turn, index)
    const fire = rngFor(seed, Stream.Ember, index)
    const embers = burnsAsEmbers(index)
    let calmFrom = tides[0].startsAt
    for (const tide of tides) {
      if (tide.tide !== 'weather') continue
      push('calm', calmFrom, tide.startsAt)
      if (embers) {
        // A fireball falls and the ground burns. It dies down by itself as the
        // sky clears, or now and then rain rolls in and puts it out. Either way
        // the deep and still tides after it give the scar time to fade before
        // the next cycle begins.
        const clearingFrom = tide.endsAt - fire.between(3, 6) * MINUTE
        const douseLength = fire.between(6, 10) * MINUTE
        const douse = fire.chance(EMBER_DOUSE_CHANCE) && clearingFrom - tide.startsAt - douseLength >= 10 * MINUTE
        if (douse) {
          // Straight onto the coals, no calm front first: they're still live
          // when it lands, and go out hissing.
          const rainFrom = clearingFrom - douseLength
          push('ember', tide.startsAt, rainFrom)
          push('rain', rainFrom, clearingFrom, fire.between(0.85, 1.02))
        } else {
          push('ember', tide.startsAt, clearingFrom)
        }
        push('clearing', clearingFrom, tide.endsAt)
        calmFrom = tide.endsAt
        continue
      }
      const snowy = rng.chance(0.42)
      let front = tide.startsAt + (snowy ? rng.between(0.65, 1.25) : rng.between(0.55, 1.15)) * MINUTE
      const clearingFrom = tide.endsAt - rng.between(3, 7) * MINUTE
      // Now and then the weather turns part-way: snow to rain, or rain to
      // snow, with a few minutes of sleet between.
      const turns = turn.chance(TURN_CHANCE)
      const turnAt = turn.between(0.4, 0.6)
      const sleetLength = turn.between(2.5, 4.5) * MINUTE
      const thundersnow = turn.chance(THUNDERSNOW_CHANCE)
      const thundersnowLength = turn.between(5, 9) * MINUTE
      const dryFront = turn.chance(DRY_FRONT_CHANCE)
      const dryFrontLength = turn.between(3.5, 6) * MINUTE
      const strikeAfter = turn.between(35, 80) * SECOND
      const strikeX = turn.between(0.18, 0.82)
      if (!snowy && dryFront && clearingFrom - tide.startsAt > dryFrontLength + 8 * MINUTE) {
        // A dry front: lightning walks in ahead of the rain, and lands.
        front = tide.startsAt + dryFrontLength
        out.push({ index: index * 16 + slot++, phase: 'rain-front', startsAt: tide.startsAt, endsAt: front, weatherSpeed: 1, strike: { at: tide.startsAt + strikeAfter, x: strikeX } })
      } else {
        push(snowy ? 'cold-front' : 'rain-front', tide.startsAt, front)
      }
      const turnFrom = front + (clearingFrom - front) * turnAt
      const canTurn = turns && clearingFrom - front > sleetLength + 8 * MINUTE
      if (snowy) {
        const snowSpeed = rng.between(0.82, 1.02)
        if (canTurn) {
          push('snow', front, turnFrom, snowSpeed)
          push('sleet', turnFrom, turnFrom + sleetLength, 0.9)
          push('rain', turnFrom + sleetLength, clearingFrom, 0.85)
        } else if (thundersnow && clearingFrom - front > thundersnowLength + 6 * MINUTE) {
          // Rarely, thunder in the snow: muffled, and a strike can leave a
          // little fire burning in a crater in the drifts.
          const from = front + (clearingFrom - front - thundersnowLength) * turnAt
          push('snow', front, from, snowSpeed)
          push('thundersnow', from, from + thundersnowLength, snowSpeed)
          push('snow', from + thundersnowLength, clearingFrom, snowSpeed)
        } else {
          push('snow', front, clearingFrom, snowSpeed)
        }
      } else {
        const rainSpeed = rng.between(0.78, 1.02)
        const storm = rng.chance(0.34)
        const stormLength = rng.between(6, 13) * MINUTE
        const stormSpeed = rng.between(0.98, 1.12)
        if (canTurn) {
          push('rain', front, turnFrom, rainSpeed)
          push('sleet', turnFrom, turnFrom + sleetLength, 0.9)
          push('snow', turnFrom + sleetLength, clearingFrom, 0.9)
        } else if (storm && clearingFrom - front > stormLength + 4 * MINUTE) {
          // A storm needs some rain before it, so a short weather tide stays rain.
          push('rain', front, clearingFrom - stormLength, rainSpeed)
          push('storm', clearingFrom - stormLength, clearingFrom, stormSpeed)
        } else {
          push('rain', front, clearingFrom, rainSpeed)
        }
      }
      push('clearing', clearingFrom, tide.endsAt)
      calmFrom = tide.endsAt
    }
    push('calm', calmFrom, tides[tides.length - 1].endsAt)
    return out
  }

  function makeLife(kind: AmbientLifeEventKind, at: number, rng: Rng): Omit<AmbientLifeEvent, 'id'> {
    const direction = rng.chance(0.5) ? 1 : -1
    if (kind === 'train') {
      return {
        kind, direction, startedAt: at,
        duration: rng.between(70_000, 120_000),
        startY: rng.between(79.4, 80.8),
        travelY: rng.between(-3.8, -2.2),
        startScale: rng.between(1.03, 1.09),
        endScale: rng.between(0.72, 0.82),
        horn: rng.chance(0.25),
      }
    }
    if (kind === 'lantern') {
      return { kind, direction, startedAt: at, duration: rng.between(122_000, 164_000), startScale: rng.between(0.94, 1.05), endScale: rng.between(0.96, 1.08) }
    }
    const towardViewer = rng.chance(0.5)
    return {
      kind, direction, startedAt: at,
      duration: rng.between(150_000, 240_000),
      startY: rng.between(8, 22),
      travelY: rng.between(-3.5, 6.5),
      startScale: towardViewer ? rng.between(0.58, 0.78) : rng.between(0.90, 1.10),
      endScale: towardViewer ? rng.between(0.92, 1.14) : rng.between(0.58, 0.80),
    }
  }

  /** The cycle's notable moments, fog and airplane: placed so none overlap. */
  function makeEvents(index: number, tides: TideSegment[], weather: Omit<WeatherSegment, 'nextPhase' | 'previousPhase'>[]): PlannedEvent[] {
    const events: PlannedEvent[] = []
    const GAP = MINUTE
    const free = (at: number, endsAt: number) => events.every((e) => endsAt + GAP <= e.at || at >= e.endsAt + GAP)

    // Try a few spots inside the allowed tides; give up quietly if the cycle is full.
    const place = (rng: Rng, allowed: readonly Tide[], duration: number): number | null => {
      const spans = tides.filter((t) => allowed.includes(t.tide)).map((t) => [t.startsAt + 30 * SECOND, t.endsAt - 30 * SECOND - duration] as const).filter(([a, b]) => b > a)
      const total = spans.reduce((sum, [a, b]) => sum + (b - a), 0)
      if (total <= 0) return null
      for (let attempt = 0; attempt < 8; attempt += 1) {
        let offset = rng.next() * total
        for (const [a, b] of spans) {
          if (offset < b - a) {
            const at = a + offset
            if (free(at, at + duration)) return at
            break
          }
          offset -= b - a
        }
      }
      return null
    }

    const addRare = (stream: Stream, slot: number, rare: RareEventKind, at: number) => {
      events.push({ id: eventId(stream, index, slot), type: 'rare', rare, at, endsAt: at + RARE_DURATION[rare] })
    }
    const addLife = (stream: Stream, slot: number, kind: AmbientLifeEventKind, rng: Rng, allowed: readonly Tide[]) => {
      const life = makeLife(kind, 0, rng)
      const at = place(rng, allowed, life.duration ?? 0)
      if (at === null) return
      events.push({ id: eventId(stream, index, slot), type: 'life', life: { ...life, startedAt: at }, at, endsAt: at + (life.duration ?? 0) })
    }

    // 1. The rarest: one per block of cycles, in the cycle the block picks.
    const block = Math.floor(index / RARE_BLOCK)
    const blockRng = rngFor(seed, Stream.VeryRare, block)
    if (index === block * RARE_BLOCK + Math.floor(RARE_BLOCK / 4) + Math.floor(blockRng.next() * (RARE_BLOCK / 2))) {
      const kind = pickWeighted(blockRng, VERY_RARE_KINDS)
      const at = place(blockRng, VERY_RARE_TIDES[kind], RARE_DURATION[kind])
      if (at !== null) addRare(Stream.VeryRare, 0, kind, at)
    }

    // 2. Fog settles as rain clears, on wet ground.
    const clearing = weather.find((w) => w.phase === 'clearing')
    const fogRng = rngFor(seed, Stream.Fog, index)
    // Not after embers burning out on their own: that ground is dry.
    const dryClearing = weather.some((w) => w.phase === 'ember') && !weather.some((w) => w.phase === 'rain')
    if (clearing && !dryClearing && fogRng.chance(FOG_CHANCE)) {
      const at = clearing.startsAt + fogRng.between(10, 38) * SECOND
      if (free(at, at + RARE_DURATION['ground-fog'])) addRare(Stream.Fog, 0, 'ground-fog', at)
    }

    // 3. A new world proves it's alive: an owl or a lantern in its first minutes.
    if (index === 0) {
      const opening = rngFor(seed, Stream.Opening, 0)
      if (opening.chance(0.5)) {
        const at = place(opening, ['lively'], RARE_DURATION.owl)
        if (at !== null) addRare(Stream.Opening, 0, 'owl', at)
      } else {
        addLife(Stream.Opening, 1, 'lantern', opening, ['lively'])
      }
    }

    // 4. The cycle's notable moments.
    const notable = rngFor(seed, Stream.Notable, index)
    const count = pickWeighted(notable, NOTABLE_COUNT)
    const picked = new Set<NotableKind>()
    for (let slot = 0; slot < count; slot += 1) {
      // Never the same kind twice in a cycle: two owls minutes apart look like a glitch.
      let kind = pickWeighted(notable, NOTABLE_KINDS)
      for (let retry = 0; retry < 4 && picked.has(kind); retry += 1) kind = pickWeighted(notable, NOTABLE_KINDS)
      if (picked.has(kind)) continue
      picked.add(kind)
      if (kind === 'train' || kind === 'lantern') {
        addLife(Stream.Notable, slot, kind, notable, NOTABLE_TIDES[kind])
        continue
      }
      // (The owl army and the abduction are among the rarest sights, above.)
      const at = place(notable, NOTABLE_TIDES[kind], RARE_DURATION[kind])
      if (at !== null) addRare(Stream.Notable, slot, kind, at)
    }

    // 5. Now and then an airplane crosses a calm sky.
    const airplane = rngFor(seed, Stream.Airplane, index)
    if (airplane.chance(AIRPLANE_CHANCE)) addLife(Stream.Airplane, 0, 'airplane', airplane, ['lively', 'still'])

    // 6. A dry front's strike, before its rain.
    for (const segment of weather) {
      if (!segment.strike) continue
      const { at, x } = segment.strike
      events.push({ id: eventId(Stream.Turn, index, segment.index % 16), type: 'sky', sky: { kind: 'dry-strike', startX: x * 100 }, at, endsAt: at + 2 * SECOND })
    }

    // 7. A front rolling in dims the moon as it arrives.
    for (const segment of weather) {
      if (segment.phase !== 'rain-front' && segment.phase !== 'cold-front') continue
      const veil = rngFor(seed, Stream.PhaseVeil, segment.index)
      const duration = segment.phase === 'rain-front' ? veil.between(18_000, 32_000) : veil.between(20_000, 38_000)
      events.push({ id: eventId(Stream.PhaseVeil, index, segment.index % 16), type: 'sky', sky: { kind: 'moon-veil', duration }, at: segment.startsAt, endsAt: segment.startsAt + duration })
    }

    return events.sort((a, b) => a.at - b.at || a.id - b.id)
  }

  const cycles: Cycle[] = []
  let lastWeatherPhase: AlivePhase | null = null

  function addCycle(index: number, startsAt: number) {
    const tides = makeTides(index, startsAt)
    const raw = makeWeather(index, tides)
    const weather: WeatherSegment[] = raw.map((segment, i) => ({
      ...segment,
      previousPhase: i === 0 ? lastWeatherPhase : raw[i - 1].phase,
      // The next cycle always opens calm.
      nextPhase: i + 1 < raw.length ? raw[i + 1].phase : 'calm',
    }))
    lastWeatherPhase = weather[weather.length - 1].phase
    cycles.push({ index, startsAt, endsAt: tides[tides.length - 1].endsAt, tides, weather, events: makeEvents(index, tides, raw) })
  }

  function addNextCycle() {
    const last = cycles[cycles.length - 1]
    addCycle(last.index + 1, last.endsAt)
  }

  // An old world (a house world, a tab left open for weeks) doesn't build every
  // cycle since its epoch. Only a cycle's tide lengths decide where the next
  // one starts, and those are a few draws each, so the plan steps over the old
  // cycles cheaply and builds just the recent ones in full. Every cycle ends
  // calm (its last tide is always Still), so nothing else carries across.
  const CHECKPOINT_EVERY = 256
  const checkpoints: { index: number; startsAt: number }[] = [{ index: 0, startsAt: epoch }]

  /** Start the retained history at the cycle containing `time`. */
  function restartAt(time: number) {
    let mark = checkpoints[0]
    for (const checkpoint of checkpoints) if (checkpoint.startsAt <= time) mark = checkpoint
    let { index, startsAt } = mark
    for (;;) {
      const tides = makeTides(index, startsAt)
      const endsAt = tides[tides.length - 1].endsAt
      if (endsAt > time) break
      index += 1
      startsAt = endsAt
      if (index % CHECKPOINT_EVERY === 0 && index / CHECKPOINT_EVERY === checkpoints.length) checkpoints.push({ index, startsAt })
    }
    cycles.length = 0
    microCache.clear()
    meteorCache.clear()
    seasonCache.clear()
    foxCache.clear()
    lastWeatherPhase = index === 0 ? null : 'calm'
    addCycle(index, startsAt)
  }

  function ensureCycles(until: number) {
    // A first question, or one far past everything built so far: skip ahead.
    if (cycles.length === 0 || until - cycles[cycles.length - 1].endsAt > RETAIN) restartAt(Math.max(epoch, until - RETAIN))
    while (cycles[cycles.length - 1].endsAt <= until) addNextCycle()
  }

  function cycleAt(time: number): Cycle {
    const t = Math.max(epoch, time)
    ensureCycles(t)
    // Further back than the history kept: rebuild from there (same answers).
    if (t < cycles[0].startsAt) {
      restartAt(t)
      ensureCycles(t)
    }
    let low = 0
    let high = cycles.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (cycles[mid].startsAt <= t) low = mid
      else high = mid - 1
    }
    return cycles[low]
  }

  function tideAt(time: number): TideSegment {
    const t = Math.max(epoch, time)
    const cycle = cycleAt(t)
    return cycle.tides.find((tide) => t < tide.endsAt) ?? cycle.tides[cycle.tides.length - 1]
  }

  function weatherAt(time: number): WeatherSegment {
    const t = Math.max(epoch, time)
    const cycle = cycleAt(t)
    return cycle.weather.find((segment) => t < segment.endsAt) ?? cycle.weather[cycle.weather.length - 1]
  }

  // --- Small moments, worked out per cycle when first asked for ---------------

  const microCache = new Map<number, PlannedEvent[]>()

  function microFor(cycle: Cycle): PlannedEvent[] {
    const cached = microCache.get(cycle.index)
    if (cached) return cached
    const rng = rngFor(seed, Stream.Micro, cycle.index)
    const events: PlannedEvent[] = []
    const busy = (t: number) => cycle.events.some((e) => e.type === 'rare' && e.at <= t && t < e.endsAt)
    let slot = 0
    let at = cycle.startsAt + (cycle.index === 0 ? rng.between(12, 26) * SECOND : rng.between(...MICRO_GAP.lively))
    while (at < cycle.endsAt) {
      const tide = cycle.tides.find((t) => at < t.endsAt) ?? cycle.tides[cycle.tides.length - 1]
      const phase = (cycle.weather.find((w) => at < w.endsAt) ?? cycle.weather[cycle.weather.length - 1]).phase
      const id = eventId(Stream.Micro, cycle.index, slot)
      slot += 1
      if (!isStormy(phase) && !busy(at)) {
        if (WET_SKY.has(phase)) {
          const roll = rng.next()
          const sky: Omit<AliveSkyEvent, 'id'> = roll < 0.52
            ? { kind: 'moon-veil', duration: rng.between(16_000, 34_000) }
            : roll < 0.90
              ? { kind: 'distant-flash', duration: rng.between(1_100, 1_800) }
              : { kind: 'depth-flash', duration: rng.between(900, 1_350) }
          events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
        } else {
          const table = MICRO_KINDS[tide.tide === 'weather' ? 'lively' : tide.tide]
          const kind = pickWeighted(rng, table)
          if (phase === 'ember' && (kind === 'fireflies' || kind === 'meteor-impact')) {
            // Nothing: fireflies keep away from a fire, and one fireball is enough.
          } else if (kind === 'halo') {
            events.push({ id, type: 'halo', at, endsAt: at + rng.between(24, 48) * SECOND })
          } else if (kind === 'fireflies') {
            const multiplier = rng.between(1.55, 2.25)
            events.push({ id, type: 'fireflies', multiplier, at, endsAt: at + rng.between(70, 180) * SECOND })
          } else if (kind === 'meteor-shower') {
            const sky: Omit<AliveSkyEvent, 'id'> = { kind, direction: rng.chance(0.5) ? 1 : -1, count: 4 + Math.floor(rng.next() * 4), duration: rng.between(6_200, 9_000) }
            events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
          } else if (kind === 'shooting-star') {
            const direction = rng.chance(0.5) ? 1 : -1
            const sky: Omit<AliveSkyEvent, 'id'> = {
              kind,
              startX: direction > 0 ? rng.between(8, 46) : rng.between(54, 90),
              startY: rng.between(6, 27),
              travelX: direction * rng.between(46, 78),
              travelY: rng.between(32, 68),
              duration: rng.between(1_900, 3_100),
              direction,
            }
            events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
          } else if (kind === 'moon-veil') {
            const sky: Omit<AliveSkyEvent, 'id'> = { kind, duration: rng.between(18_000, 36_000) }
            events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
          } else {
            // Rarely, one of the things crossing the sky actually reaches the world.
            events.push({ id, type: 'sky', sky: { kind: 'meteor-impact' }, at, endsAt: at + 4 * SECOND })
          }
        }
      }
      at += rng.between(...MICRO_GAP[tide.tide])
    }
    microCache.set(cycle.index, events)
    return events
  }

  // --- Real meteor showers ---------------------------------------------------
  // On the nights of a real shower, its meteors arrive at random (the gaps of
  // a Poisson process), as often as the date says, all streaming away from the
  // radiant. Behind cloud they're simply not there. Their own stream, so a
  // shower night moves nothing else in the world.

  const meteorCache = new Map<number, PlannedEvent[]>()

  function meteorsFor(cycle: Cycle): PlannedEvent[] {
    const cached = meteorCache.get(cycle.index)
    if (cached) return cached
    const events: PlannedEvent[] = []
    meteorCache.set(cycle.index, events)
    if (!showerAt(cycle.startsAt) && !showerAt(cycle.endsAt)) return events
    const rng = rngFor(seed, Stream.Shower, cycle.index)
    const busy = (t: number) => cycle.events.some((e) => e.type === 'rare' && isHeroKind(e.rare) && e.at - 5 * SECOND <= t && t < e.endsAt)
    let at = cycle.startsAt
    let slot = 0
    while (slot < 1000) {
      const now = showerAt(at)
      if (!now) {
        at += 10 * MINUTE
        if (at >= cycle.endsAt) break
        continue
      }
      at += -Math.log(1 - rng.next()) / (now.perHour / HOUR)
      if (at >= cycle.endsAt) break
      const meteor = makeMeteor(now.shower.id, at, rng)
      const phase = (cycle.weather.find((w) => at < w.endsAt) ?? cycle.weather[cycle.weather.length - 1]).phase
      if (!meteor || !skyFitsPhase('shooting-star', phase) || busy(at)) continue
      events.push({ id: eventId(Stream.Shower, cycle.index, slot), type: 'meteor', meteor, at, endsAt: at + meteor.duration })
      slot += 1
    }
    return events
  }

  function makeMeteor(id: ShowerId, at: number, rng: Rng): ShowerMeteor | null {
    const shower = SHOWER_BY_ID[id]
    const radiant = radiantAt(shower, at)
    const fireball = rng.chance(shower.fireball)
    // Draw directions until one starts in open sky (some radiants sit high).
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const angle = rng.next() * Math.PI * 2
      const distance = rng.between(8, 46)
      const startX = radiant.x + Math.cos(angle) * distance
      const startY = radiant.y + Math.sin(angle) * distance * 0.8
      if (startX < 3 || startX > 97 || startY < 3 || startY > 52) continue
      // Near the radiant they come almost head-on: short. Further out, long.
      const length = (8 + distance * 0.5 + rng.next() * 18) * (fireball ? 1.6 : 1)
      return {
        shower: id,
        startX,
        startY,
        travelX: Math.cos(angle) * length,
        travelY: Math.sin(angle) * length * 0.8,
        duration: ((500 + length * 28) / shower.speed) * (fireball ? 1.3 : 1),
        brightness: fireball ? 1 : 0.32 + 0.6 * rng.next() ** 2.5,
        fireball,
      }
    }
    return null
  }

  // --- The calendar's visitors -----------------------------------------------
  // In a season's window (seasons.ts) its event comes at random, at the
  // season's rate, into gaps the cycle's own moments leave free. Each season
  // draws from a stream named after it, so a season coming or going moves
  // nothing else in the world, and never another season.

  const seasonCache = new Map<number, PlannedEvent[]>()

  function seasonalFor(cycle: Cycle): PlannedEvent[] {
    const cached = seasonCache.get(cycle.index)
    if (cached) return cached
    const events: PlannedEvent[] = []
    seasonCache.set(cycle.index, events)
    if (!anySeasonBetween(cycle.startsAt, cycle.endsAt)) return events
    const free = (at: number, endsAt: number) => [...cycle.events, ...events].every((e) => endsAt + MINUTE <= e.at || at >= e.endsAt + MINUTE)
    const phaseAt = (t: number) => (cycle.weather.find((w) => t < w.endsAt) ?? cycle.weather[cycle.weather.length - 1]).phase
    const seasons = new Map<string, RareEventKind>()
    for (let t = cycle.startsAt; t < cycle.endsAt; t += 10 * MINUTE) for (const { season } of seasonsAt(t)) seasons.set(season.id, season.kind)
    let slot = 0
    for (const [id, kind] of seasons) {
      const rng = rngFor(seed, 100 + seasonKey(id), cycle.index)
      const duration = RARE_DURATION[kind]
      let at = cycle.startsAt
      for (let draws = 0; draws < 200; draws += 1) {
        const rate = seasonsAt(at).find((active) => active.season.id === id)?.perHour ?? 0
        if (rate <= 0) {
          at += 10 * MINUTE
          if (at >= cycle.endsAt) break
          continue
        }
        at += -Math.log(1 - rng.next()) / (rate / HOUR)
        if (at + duration >= cycle.endsAt) break
        if (!seasonsAt(at).some((active) => active.season.id === id)) continue
        if (isStormy(phaseAt(at)) || !free(at, at + duration)) continue
        events.push({ id: eventId(Stream.Season, cycle.index, slot), type: 'rare', rare: kind, at, endsAt: at + duration })
        slot += 1
      }
    }
    events.sort((a, b) => a.at - b.at)
    return events
  }

  // --- The fox in the snow -----------------------------------------------------
  // Placed last, into a gap everything else leaves free, from its own stream,
  // so he moves nothing that was already in the world.

  const foxCache = new Map<number, PlannedEvent[]>()

  function foxFor(cycle: Cycle): PlannedEvent[] {
    const cached = foxCache.get(cycle.index)
    if (cached) return cached
    const events: PlannedEvent[] = []
    foxCache.set(cycle.index, events)
    const from = seed === 10 ? FOX_FROM_NIGHT_10 : FOX_FROM
    if (cycle.endsAt <= from) return events
    const rng = rngFor(seed, Stream.Fox, cycle.index)
    if (!rng.chance(FOX_CHANCE)) return events
    const duration = RARE_DURATION['snow-fox']
    const spans: [number, number][] = []
    let snowingSince = 0
    cycle.weather.forEach((segment, i) => {
      const snowing = segment.phase === 'snow' || segment.phase === 'thundersnow'
      const before = cycle.weather[i - 1]?.phase
      if (snowing && before !== 'snow' && before !== 'thundersnow') snowingSince = segment.startsAt
      if (segment.phase !== 'snow') return
      const a = Math.max(segment.startsAt + 20 * SECOND, snowingSince + FOX_SNOW_BEFORE, from)
      const b = segment.endsAt - 20 * SECOND - duration
      if (b > a) spans.push([a, b])
    })
    const total = spans.reduce((sum, [a, b]) => sum + (b - a), 0)
    if (total <= 0) return events
    const others = [...cycle.events.filter((e) => e.type !== 'sky'), ...seasonalFor(cycle)]
    for (let attempt = 0; attempt < 8; attempt += 1) {
      let offset = rng.next() * total
      const span = spans.find(([a, b]) => {
        if (offset < b - a) return true
        offset -= b - a
        return false
      })
      if (!span) continue
      const at = span[0] + offset
      const endsAt = at + duration
      if (!others.every((e) => endsAt + MINUTE <= e.at || at >= e.endsAt + MINUTE)) continue
      events.push({ id: eventId(Stream.Fox, cycle.index, 0), type: 'rare', rare: 'snow-fox', at, endsAt })
      break
    }
    return events
  }

  // --- Forgetting the distant past ------------------------------------------

  let furthest = epoch
  function forget(now: number) {
    if (now <= furthest) return
    furthest = now
    const keepAfter = furthest - RETAIN
    let drop = 0
    while (drop < cycles.length - 1 && cycles[drop].endsAt < keepAfter) drop += 1
    if (drop > 64) {
      for (const cycle of cycles.slice(0, drop)) {
        microCache.delete(cycle.index)
        meteorCache.delete(cycle.index)
        seasonCache.delete(cycle.index)
        foxCache.delete(cycle.index)
      }
      cycles.splice(0, drop)
    }
  }

  // --- Questions ----------------------------------------------------------------

  /** Every event that starts in [from, to), in time order. */
  function eventsBetween(from: number, to: number): PlannedEvent[] {
    const start = Math.max(epoch, from)
    if (to <= start) return []
    const first = cycleAt(start)
    ensureCycles(to)
    const found: PlannedEvent[] = []
    for (const cycle of cycles) {
      if (cycle.endsAt <= start || cycle.index < first.index) continue
      if (cycle.startsAt >= to) break
      for (const event of cycle.events) if (event.at >= start && event.at < to) found.push(event)
      for (const event of microFor(cycle)) if (event.at >= start && event.at < to) found.push(event)
      for (const event of meteorsFor(cycle)) if (event.at >= start && event.at < to) found.push(event)
      for (const event of seasonalFor(cycle)) if (event.at >= start && event.at < to) found.push(event)
      for (const event of foxFor(cycle)) if (event.at >= start && event.at < to) found.push(event)
    }
    forget(to)
    return found.sort((a, b) => a.at - b.at || a.id - b.id)
  }

  /** The world at one moment: its tide, weather, and every event still under way. */
  function worldAt(time: number) {
    const t = Math.max(epoch, time)
    const weather = weatherAt(t)
    const tide = tideAt(t)
    const active = eventsBetween(t - 5 * MINUTE, t + 1).filter((event) => event.endsAt > t)
    return { time: t, tide, weather, active }
  }

  return { seed, epoch, tideAt, weatherAt, eventsBetween, worldAt }
}

export type WorldPlan = ReturnType<typeof createWorldPlan>

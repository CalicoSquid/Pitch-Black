// The world as a pure function of a seed and time.
//
// createWorldPlan({ seed, epoch }) works out everything a person would notice
// (the weather, every hero sighting, owl, train, lantern, shooting star) from
// the seed alone. Ask it about any moment, in any order, and it always gives
// the same answer: that is what lets a world keep going while the tab is closed,
// lets a recording be rendered twice identically, and lets the morning card and
// YouTube chapters read the night's events straight from the plan.
//
// No DOM, no audio, no clock reads, no Math.random. Times are wall-clock ms.
// Purely decorative randomness (raindrop jitter, snowflake positions) stays in
// the scenes; only what you would notice comes from here.
//
// Each system draws from its own seeded stream, so adding a new creature later
// never moves when the train comes.

import type { RareEventKind } from '../layers/RareEventLayers'

export type AlivePhase = 'calm' | 'rain-front' | 'rain' | 'storm' | 'clearing' | 'cold-front' | 'snow'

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
}

export type AliveSkyEvent = {
  id: number
  kind: 'shooting-star' | 'meteor-shower' | 'meteor-impact' | 'distant-flash' | 'depth-flash' | 'moon-veil'
  startX?: number
  startY?: number
  travelX?: number
  travelY?: number
  duration?: number
  direction?: number
  count?: number
}

export type WorldSeed = { seed: number; epoch: number }

export type WeatherSegment = {
  index: number
  phase: AlivePhase
  previousPhase: AlivePhase | null
  nextPhase: AlivePhase
  startsAt: number
  endsAt: number
  weatherSpeed: number
}

type Timed = { id: number; at: number; endsAt: number }
export type PlannedEvent =
  | Timed & { type: 'sky'; sky: Omit<AliveSkyEvent, 'id'> }
  | Timed & { type: 'halo' }
  | Timed & { type: 'fireflies'; multiplier: number }
  | Timed & { type: 'rare'; rare: RareEventKind }
  | Timed & { type: 'life'; life: Omit<AmbientLifeEvent, 'id'> }

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const MICRO_BLOCK = HOUR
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
  'owl-army': 7_650,
  'owl-ufo': 15_600,
}

const HERO_KINDS = ['aurora', 'great-meteor', 'supernova'] as const
type HeroKind = typeof HERO_KINDS[number]
const HERO_GAP: Record<HeroKind, [number, number]> = {
  aurora: [6 * HOUR, 10 * HOUR],
  'great-meteor': [3 * HOUR, 6 * HOUR],
  supernova: [6 * HOUR, 12 * HOUR],
}

export function isHeroKind(kind: RareEventKind) {
  return kind === 'aurora' || kind === 'great-meteor' || kind === 'supernova'
}

// --- Where each kind of event can happen -----------------------------------
// Shared with the live player, which re-checks them against a manually chosen
// scene (picking rain fixes only the weather; your world's events stay put).

const CLEAR_SKY: ReadonlySet<AlivePhase> = new Set(['calm', 'clearing', 'cold-front', 'snow'])
const WET_SKY: ReadonlySet<AlivePhase> = new Set(['rain', 'rain-front', 'cold-front'])

export function rareFitsPhase(kind: RareEventKind, phase: AlivePhase) {
  if (isHeroKind(kind)) return true
  if (kind === 'impossible-star') return phase === 'calm' || phase === 'clearing' || phase === 'cold-front'
  if (kind === 'ground-fog') return phase === 'clearing' || phase === 'calm'
  return CLEAR_SKY.has(phase) // owls and the distant storm
}

export function lifeFitsPhase(kind: AmbientLifeEventKind, phase: AlivePhase) {
  if (kind === 'airplane') return CLEAR_SKY.has(phase)
  if (kind === 'train') return phase !== 'storm'
  return true
}

/** Clear enough for the moon's halo, fireflies and shooting stars. */
export function isClearSky(phase: AlivePhase) {
  return phase !== 'storm' && !WET_SKY.has(phase)
}

export function skyFitsPhase(kind: AliveSkyEvent['kind'], phase: AlivePhase) {
  if (phase === 'storm') return false
  if (kind === 'moon-veil') return true
  if (kind === 'distant-flash' || kind === 'depth-flash') return WET_SKY.has(phase)
  return !WET_SKY.has(phase) // shooting stars, meteor showers, the impact
}

// --- Seeded randomness ------------------------------------------------------

const Stream = {
  Weather: 1,
  Aurora: 2,
  GreatMeteor: 3,
  Supernova: 4,
  Owl: 5,
  DistantStorm: 6,
  ImpossibleStar: 7,
  Fog: 8,
  Airplane: 9,
  Train: 10,
  Lantern: 11,
  Micro: 12,
  PhaseVeil: 13,
} as const
type Stream = typeof Stream[keyof typeof Stream]
/** Index offset for an event's own details, so they never reuse the draw that timed it. */
const DETAILS = 0x40000000
const HERO_STREAM: Record<HeroKind, Stream> = { aurora: Stream.Aurora, 'great-meteor': Stream.GreatMeteor, supernova: Stream.Supernova }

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

/** Unique, stable ids: the stream in the low bits, the draw above it. */
const eventId = (stream: Stream, index: number) => index * 16 + stream

// --- The plan -----------------------------------------------------------------

type Cursor = { index: number; at: number }
type RareCandidate = { stream: Stream; index: number; at: number; rare: RareEventKind }

/** Is any event in a time-ordered list under way at t? Looks back at most maxSpan. */
function activeIn(list: PlannedEvent[], t: number, maxSpan: number) {
  let low = 0
  let high = list.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (list[mid].at <= t) low = mid + 1
    else high = mid
  }
  for (let i = low - 1; i >= 0 && list[i].at > t - maxSpan; i -= 1) if (t < list[i].endsAt) return true
  return false
}

/** The first event in a time-ordered list starting strictly inside (from, to). */
function firstStartIn(list: PlannedEvent[], from: number, to: number, accept: (event: PlannedEvent) => boolean = () => true) {
  let low = 0
  let high = list.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (list[mid].at <= from) low = mid + 1
    else high = mid
  }
  for (let i = low; i < list.length && list[i].at < to; i += 1) if (accept(list[i])) return list[i]
  return null
}

const LONGEST_RARE = Math.max(...Object.values(RARE_DURATION))

export function createWorldPlan({ seed, epoch }: WorldSeed) {
  // Weather: a chain of phases from the world's first moment.
  const segments: WeatherSegment[] = []

  function makeSegment(index: number, phase: AlivePhase, startsAt: number, previousPhase: AlivePhase | null): WeatherSegment {
    const rng = rngFor(seed, Stream.Weather, index)
    const base = { index, phase, previousPhase, startsAt }
    if (phase === 'calm') {
      // A brand-new world shows it's alive fairly quickly; later calms are slower.
      const opening = index === 0
      const roll = rng.next()
      const nextPhase: AlivePhase = opening
        ? (roll < 0.56 ? 'rain-front' : 'cold-front')
        : roll < 0.42 ? 'rain-front' : roll < 0.72 ? 'cold-front' : 'calm'
      return { ...base, nextPhase, endsAt: startsAt + rng.between(opening ? 1.8 : 7, opening ? 3.0 : 18) * MINUTE, weatherSpeed: 1 }
    }
    if (phase === 'rain-front') return { ...base, nextPhase: 'rain', endsAt: startsAt + rng.between(0.55, 1.15) * MINUTE, weatherSpeed: 1 }
    if (phase === 'rain') {
      const nextPhase: AlivePhase = rng.chance(0.34) ? 'storm' : 'clearing'
      return { ...base, nextPhase, endsAt: startsAt + rng.between(8, 18) * MINUTE, weatherSpeed: rng.between(0.78, 1.02) }
    }
    if (phase === 'storm') return { ...base, nextPhase: 'clearing', endsAt: startsAt + rng.between(6, 13) * MINUTE, weatherSpeed: rng.between(0.98, 1.12) }
    if (phase === 'clearing') return { ...base, nextPhase: 'calm', endsAt: startsAt + rng.between(3, 7) * MINUTE, weatherSpeed: 1 }
    if (phase === 'cold-front') return { ...base, nextPhase: 'snow', endsAt: startsAt + rng.between(0.65, 1.25) * MINUTE, weatherSpeed: 1 }
    return { ...base, nextPhase: 'clearing', endsAt: startsAt + rng.between(9, 21) * MINUTE, weatherSpeed: rng.between(0.82, 1.02) }
  }

  let lastSegment = makeSegment(0, 'calm', epoch, null)
  segments.push(lastSegment)

  function ensureWeather(until: number) {
    while (lastSegment.endsAt <= until) {
      lastSegment = makeSegment(lastSegment.index + 1, lastSegment.nextPhase, lastSegment.endsAt, lastSegment.phase)
      segments.push(lastSegment)
    }
  }

  function weatherAt(time: number): WeatherSegment {
    const t = Math.max(epoch, time)
    ensureWeather(t)
    let low = 0
    let high = segments.length - 1
    if (t < segments[0].startsAt) return segments[0] // older than retained history
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (segments[mid].startsAt <= t) low = mid
      else high = mid - 1
    }
    return segments[low]
  }

  // Heroes: aurora, great meteor and supernova keep their own sparse cadence.
  const heroes: PlannedEvent[] = []
  const heroCursor = Object.fromEntries(HERO_KINDS.map((kind) => {
    const [min, max] = HERO_GAP[kind]
    return [kind, { index: 0, at: epoch + rngFor(seed, HERO_STREAM[kind], 0).between(min, max) }]
  })) as Record<HeroKind, Cursor>
  let heroHorizon = epoch

  function ensureHeroes(until: number) {
    if (until <= heroHorizon) return
    for (const kind of HERO_KINDS) {
      const cursor = heroCursor[kind]
      while (cursor.at < until) {
        heroes.push({ id: eventId(HERO_STREAM[kind], cursor.index), type: 'rare', rare: kind, at: cursor.at, endsAt: cursor.at + RARE_DURATION[kind] })
        cursor.index += 1
        const [min, max] = HERO_GAP[kind]
        cursor.at += rngFor(seed, HERO_STREAM[kind], cursor.index).between(min, max)
      }
    }
    heroes.sort((a, b) => a.at - b.at || a.id - b.id)
    heroHorizon = until
  }

  const heroActiveAt = (t: number) => activeIn(heroes, t, LONGEST_RARE)
  const firstHeroStartIn = (from: number, to: number) => firstStartIn(heroes, from, to)?.at ?? Number.POSITIVE_INFINITY

  // Rare sightings: owls, the distant storm, the impossible star and fog after
  // rain. One at a time, never during a hero, and a hero cuts one short.
  const rares: PlannedEvent[] = []
  const owl: Cursor = { index: 0, at: epoch + rngFor(seed, Stream.Owl, 0).between(45, 90) * MINUTE }
  const distantStorm: Cursor = { index: 0, at: epoch + rngFor(seed, Stream.DistantStorm, 0).between(20, 45) * MINUTE }
  const impossibleStar: Cursor = { index: 0, at: epoch + rngFor(seed, Stream.ImpossibleStar, 0).between(15, 35) * MINUTE }
  let fogSegment = 0 // next weather segment to consider for fog
  let pendingFog: RareCandidate | null = null
  let rareHorizon = epoch
  let lastRareEnd = Number.NEGATIVE_INFINITY

  function nextFogCandidate(until: number): RareCandidate | null {
    if (pendingFog) return pendingFog
    while (true) {
      ensureWeather(until)
      const segment = segments[fogSegment - segments[0].index]
      if (!segment || segment.startsAt >= until) return null
      fogSegment += 1
      if (segment.phase !== 'clearing' || (segment.previousPhase !== 'rain' && segment.previousPhase !== 'storm')) continue
      const rng = rngFor(seed, Stream.Fog, segment.index)
      if (!rng.chance(0.64)) continue
      pendingFog = { stream: Stream.Fog, index: segment.index, at: segment.startsAt + rng.between(10, 38) * SECOND, rare: 'ground-fog' }
      return pendingFog
    }
  }

  function ensureRares(until: number) {
    if (until <= rareHorizon) return
    ensureHeroes(until + 5 * MINUTE)
    while (true) {
      const owlRoll = rngFor(seed, Stream.Owl, owl.index + DETAILS).next()
      const candidates: RareCandidate[] = [
        { stream: Stream.Owl, index: owl.index, at: owl.at, rare: owlRoll < 0.10 ? 'owl-ufo' : owlRoll < 0.20 ? 'owl-army' : 'owl' },
        { stream: Stream.DistantStorm, index: distantStorm.index, at: distantStorm.at, rare: 'distant-storm' },
        { stream: Stream.ImpossibleStar, index: impossibleStar.index, at: impossibleStar.at, rare: 'impossible-star' },
      ]
      const fog = nextFogCandidate(until)
      if (fog) candidates.push(fog)
      candidates.sort((a, b) => a.at - b.at || a.stream - b.stream)
      const candidate = candidates[0]
      if (candidate.at >= until) break

      const fits = rareFitsPhase(candidate.rare, weatherAt(candidate.at).phase)
      const free = candidate.at >= lastRareEnd && !heroActiveAt(candidate.at)
      const happens = fits && free
      if (happens) {
        const naturalEnd = candidate.at + RARE_DURATION[candidate.rare]
        const endsAt = Math.min(naturalEnd, firstHeroStartIn(candidate.at, naturalEnd))
        rares.push({ id: eventId(candidate.stream, candidate.index), type: 'rare', rare: candidate.rare, at: candidate.at, endsAt })
        lastRareEnd = endsAt
      }

      // Advance the stream that just had its chance. A missed window retries
      // soon; a sighting waits for its normal sparse cadence.
      if (candidate.stream === Stream.Fog) {
        pendingFog = null
      } else {
        const cursor = candidate.stream === Stream.Owl ? owl : candidate.stream === Stream.DistantStorm ? distantStorm : impossibleStar
        cursor.index += 1
        const rng = rngFor(seed, candidate.stream, cursor.index)
        const [retryMin, retryMax, gapMin, gapMax] = candidate.stream === Stream.Owl ? [5, 11, 45, 90]
          : candidate.stream === Stream.DistantStorm ? [3, 7, 20, 45] : [3, 7, 15, 35]
        cursor.at += (happens ? rng.between(gapMin, gapMax) : rng.between(retryMin, retryMax)) * MINUTE
      }
    }
    rareHorizon = until
  }

  const anyRareActiveAt = (t: number) => heroActiveAt(t) || activeIn(rares, t, LONGEST_RARE)

  // Ambient life: airplanes, the night train and lanterns, one crossing at a time.
  const lives: PlannedEvent[] = []
  const airplane: Cursor = { index: 0, at: epoch + rngFor(seed, Stream.Airplane, 0).between(45, 100) * MINUTE }
  const train: Cursor = { index: 0, at: epoch + rngFor(seed, Stream.Train, 0).between(2, 4) * HOUR }
  const lantern: Cursor = { index: 0, at: epoch + rngFor(seed, Stream.Lantern, 0).between(70, 140) * MINUTE }
  let lifeHorizon = epoch
  let lastLifeEnd = Number.NEGATIVE_INFINITY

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

  function ensureLife(until: number) {
    if (until <= lifeHorizon) return
    ensureRares(until)
    ensureHeroes(until + 5 * MINUTE)
    while (true) {
      const streams: [Stream, Cursor, AmbientLifeEventKind][] = [
        [Stream.Airplane, airplane, 'airplane'],
        [Stream.Train, train, 'train'],
        [Stream.Lantern, lantern, 'lantern'],
      ]
      streams.sort((a, b) => a[1].at - b[1].at || a[0] - b[0])
      const [stream, cursor, kind] = streams[0]
      if (cursor.at >= until) break
      const at = cursor.at
      const fits = lifeFitsPhase(kind, weatherAt(at).phase)
      const quiet = kind === 'train' ? !heroActiveAt(at) : !anyRareActiveAt(at)
      const happens = fits && quiet && at >= lastLifeEnd
      if (happens) {
        const life = makeLife(kind, at, rngFor(seed, stream, cursor.index + DETAILS))
        let endsAt = at + (life.duration ?? 0)
        // Aurora and the great meteor clear the sky of crossings as they arrive.
        const clearing = firstStartIn(heroes, at, endsAt, (hero) => hero.type === 'rare' && (hero.rare === 'aurora' || hero.rare === 'great-meteor'))
        if (clearing) {
          life.cancelledAt = clearing.at
          endsAt = clearing.at + 1_600
        }
        lives.push({ id: eventId(stream, cursor.index), type: 'life', life, at, endsAt })
        lastLifeEnd = endsAt
      }
      cursor.index += 1
      const nextRng = rngFor(seed, stream, cursor.index)
      if (kind === 'train') cursor.at = at + nextRng.between(2, 4) * HOUR // a missed train just waits for the next
      else if (!happens) cursor.at = at + nextRng.between(5, 11) * MINUTE
      else cursor.at = at + (kind === 'airplane' ? nextRng.between(45, 100) : nextRng.between(70, 140)) * MINUTE
    }
    lifeHorizon = until
  }

  // Small moments (shooting stars, the moon's halo, fireflies, veils, distant
  // flashes) are frequent, so they are worked out per hour-long block: any
  // moment can be answered without replaying everything before it.
  const microBlocks = new Map<number, PlannedEvent[]>()

  function microBlock(block: number): PlannedEvent[] {
    const cached = microBlocks.get(block)
    if (cached) return cached
    const blockStart = epoch + block * MICRO_BLOCK
    const blockEnd = blockStart + MICRO_BLOCK
    ensureRares(blockEnd)
    const rng = rngFor(seed, Stream.Micro, block)
    const events: PlannedEvent[] = []
    let n = 0
    let at = blockStart + (block === 0 ? rng.between(12, 26) : rng.between(38, 92)) * SECOND
    while (at < blockEnd) {
      const phase = weatherAt(at).phase
      const id = eventId(Stream.Micro, block * 4096 + n)
      n += 1
      if (phase !== 'storm' && !anyRareActiveAt(at)) {
        if (phase === 'rain' || phase === 'rain-front' || phase === 'cold-front') {
          const roll = rng.next()
          const sky: Omit<AliveSkyEvent, 'id'> = roll < 0.52
            ? { kind: 'moon-veil', duration: rng.between(16_000, 34_000) }
            : roll < 0.90
              ? { kind: 'distant-flash', duration: rng.between(1_100, 1_800) }
              : { kind: 'depth-flash', duration: rng.between(900, 1_350) }
          events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
        } else {
          const roll = rng.next()
          if (roll < 0.20) {
            events.push({ id, type: 'halo', at, endsAt: at + rng.between(24, 48) * SECOND })
          } else if (roll < 0.37) {
            const multiplier = rng.between(1.55, 2.25)
            events.push({ id, type: 'fireflies', multiplier, at, endsAt: at + rng.between(70, 180) * SECOND })
          } else if (roll < 0.55) {
            const sky: Omit<AliveSkyEvent, 'id'> = {
              kind: 'meteor-shower',
              direction: rng.chance(0.5) ? 1 : -1,
              count: 4 + Math.floor(rng.next() * 4),
              duration: rng.between(6_200, 9_000),
            }
            events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
          } else if (roll < 0.78) {
            const direction = rng.chance(0.5) ? 1 : -1
            const sky: Omit<AliveSkyEvent, 'id'> = {
              kind: 'shooting-star',
              startX: direction > 0 ? rng.between(8, 46) : rng.between(54, 90),
              startY: rng.between(6, 27),
              travelX: direction * rng.between(46, 78),
              travelY: rng.between(32, 68),
              duration: rng.between(1_900, 3_100),
              direction,
            }
            events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
          } else if (roll < 0.98) {
            const sky: Omit<AliveSkyEvent, 'id'> = { kind: 'moon-veil', duration: rng.between(18_000, 36_000) }
            events.push({ id, type: 'sky', sky, at, endsAt: at + (sky.duration ?? 0) })
          } else {
            // Rarely, one of the things crossing the sky actually reaches the world.
            events.push({ id, type: 'sky', sky: { kind: 'meteor-impact' }, at, endsAt: at + 4 * SECOND })
          }
        }
      }
      at += rng.between(38, 92) * SECOND
    }
    microBlocks.set(block, events)
    return events
  }

  // A front rolling in dims the moon as it arrives.
  function phaseVeils(from: number, to: number): PlannedEvent[] {
    ensureWeather(to)
    const veils: PlannedEvent[] = []
    for (const segment of segments) {
      if (segment.startsAt < from || segment.startsAt >= to) continue
      if (segment.phase !== 'rain-front' && segment.phase !== 'cold-front') continue
      const rng = rngFor(seed, Stream.PhaseVeil, segment.index)
      const duration = segment.phase === 'rain-front' ? rng.between(18_000, 32_000) : rng.between(20_000, 38_000)
      veils.push({ id: eventId(Stream.PhaseVeil, segment.index), type: 'sky', sky: { kind: 'moon-veil', duration }, at: segment.startsAt, endsAt: segment.startsAt + duration })
    }
    return veils
  }

  let furthest = epoch
  function forget(now: number) {
    if (now <= furthest) return
    furthest = now
    const keepAfter = furthest - RETAIN
    const prune = (list: PlannedEvent[]) => {
      let drop = 0
      while (drop < list.length && list[drop].endsAt < keepAfter) drop += 1
      if (drop > 256) list.splice(0, drop)
    }
    prune(heroes)
    prune(rares)
    prune(lives)
    let dropSegments = 0
    while (dropSegments < segments.length - 1 && segments[dropSegments].endsAt < keepAfter) dropSegments += 1
    if (dropSegments > 256) segments.splice(0, dropSegments)
    for (const block of microBlocks.keys()) if (epoch + (block + 1) * MICRO_BLOCK < keepAfter) microBlocks.delete(block)
  }

  /** Every event that starts in [from, to), in time order. */
  function eventsBetween(from: number, to: number): PlannedEvent[] {
    const start = Math.max(epoch, from)
    if (to <= start) return []
    ensureLife(to)
    const inRange = (event: PlannedEvent) => event.at >= start && event.at < to
    const found = [
      ...heroes.filter(inRange),
      ...rares.filter(inRange),
      ...lives.filter(inRange),
      ...phaseVeils(start, to),
    ]
    const firstBlock = Math.floor((start - epoch) / MICRO_BLOCK)
    const lastBlock = Math.floor((to - 1 - epoch) / MICRO_BLOCK)
    for (let block = firstBlock; block <= lastBlock; block += 1) found.push(...microBlock(block).filter(inRange))
    forget(to)
    return found.sort((a, b) => a.at - b.at || a.id - b.id)
  }

  /** The world at one moment: its weather, and every event still under way. */
  function worldAt(time: number) {
    const t = Math.max(epoch, time)
    const weather = weatherAt(t)
    const active = eventsBetween(t - 5 * MINUTE, t + 1).filter((event) => event.endsAt > t)
    return { time: t, weather, active }
  }

  return { seed, epoch, weatherAt, eventsBetween, worldAt }
}

export type WorldPlan = ReturnType<typeof createWorldPlan>

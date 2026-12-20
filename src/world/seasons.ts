// The world's calendar: seasonal visitors, on their real dates every year.
//
// Each entry is one event the world plays during its window. The plan
// (worldPlan.ts) places them through the night at the entry's rate, in a
// seeded stream of their own, so a season coming or going never moves an
// owl or a train. They play as rare events, so the morning card, chapters,
// replays and recordings all know about them.
//
// To add one: add an entry here, add its kind to RareEventKind with a
// duration (worldPlan RARE_DURATION) and a drawing (layers/seasonal.ts), and
// a name for the morning card. To pause one, set enabled: false. To remove
// one, delete it. `npm run seasons` lists the year; `?test=<kind>` previews
// the event, and `?timeStart=2026-12-24T23:00Z` opens the world on a date.
//
// Times are UTC. A window can run past New Year: it belongs to the year it
// starts in. Pure: no imports, no clock reads.

export type SeasonalKind = 'sleigh' | 'fireworks'

export type Season = {
  /** Stable name: it seeds the season's own random stream, so don't rename it lightly. */
  id: string
  kind: SeasonalKind
  enabled: boolean
  /** When it's on, for the year it starts in: [from, to) in UTC ms. */
  window: (year: number) => readonly [number, number]
  /** How many an hour, at a moment inside the window. */
  perHour: (time: number, year: number) => number
  /** The quiet line at the top of the screen while it's on. */
  note: (time: number, year: number) => string
}

const HOUR = 3_600_000
const utc = (year: number, month: number, day: number, hour = 0) => Date.UTC(year, month - 1, day, hour)

/** Christmas Eve night, wherever in the world it's night: the sleigh is busy. */
const christmasEve = (time: number, year: number) => time >= utc(year, 12, 24, 15) && time < utc(year, 12, 25, 9)

export const SEASONS: readonly Season[] = [
  {
    id: 'christmas',
    kind: 'sleigh',
    enabled: true,
    window: (year) => [utc(year, 12, 17), utc(year, 12, 27)],
    // About one a night through the season; several on Christmas Eve.
    perHour: (time, year) => (christmasEve(time, year) ? 0.8 : 0.16),
    note: (time, year) => (christmasEve(time, year) ? 'the sleigh is out tonight' : 'bells have been heard in the sky'),
  },
  {
    id: 'new-year',
    kind: 'fireworks',
    enabled: true,
    // Midnight goes round the world in about a day: from UTC+14 (10:00 UTC on
    // the 31st) to UTC-12 (12:00 UTC on the 1st). All that time, somewhere
    // over the hills, a town is letting off fireworks.
    window: (year) => [utc(year, 12, 31, 10), utc(year + 1, 1, 1, 12)],
    perHour: () => 1.1,
    note: () => 'somewhere, a new year is starting',
  },
]

export type ActiveSeason = { season: Season; year: number; perHour: number }

/** The seasons on at a moment (enabled ones only). */
export function seasonsAt(time: number): ActiveSeason[] {
  const active: ActiveSeason[] = []
  const year = new Date(time).getUTCFullYear()
  for (const season of SEASONS) {
    if (!season.enabled) continue
    // This year's window, or last year's still running into this one.
    for (const y of [year, year - 1]) {
      const [from, to] = season.window(y)
      if (time >= from && time < to) {
        active.push({ season, year: y, perHour: season.perHour(time, y) })
        break
      }
    }
  }
  return active
}

/** Whether any season is on at some point in [from, to). Checked hourly, which every window outlasts. */
export function anySeasonBetween(from: number, to: number) {
  for (let t = from; t < to; t += HOUR) if (seasonsAt(t).length > 0) return true
  return seasonsAt(to - 1).length > 0
}

/** The seasons' note lines at a moment, in calendar order. */
export function seasonNotesAt(time: number): string[] {
  return seasonsAt(time).map(({ season, year }) => season.note(time, year))
}

/** A small, stable number from a season's id: its random stream and id range. */
export function seasonKey(id: string) {
  let hash = 2166136261
  for (let i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  return (hash >>> 0) % 4096
}

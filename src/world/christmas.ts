// Christmas in the world: the small touches that come with the season.
//
//   - Something falls off some sleighs: a glow that drops behind the far
//     hills and slowly goes out there (layers/seasonal.ts).
//   - About once a night, the owl wears a Santa hat (RareEventLayers).
//   - A little tree with coloured lights stands in the woods across the lake,
//     away from the cabin (shoreLife.ts), from 17 December to Twelfth Night.
//   - Some trains run with coloured lights strung along their roofs, and on
//     Christmas Eve all of them do (shoreLife.ts).
//   - At midnight going into Christmas Day, far-off church bells count
//     twelve and ring a while (ChristmasBells.tsx). That one is the visitor's
//     own midnight, so it comes at local time.
//
// Dates here are UTC, as in seasons.ts. Review: ?test=sleigh&drop=1,
// ?test=owl&hat=1, ?test=train&festive=1, ?test=cabin, ?test=bells.

const DAY = 86_400_000
const HOUR = 3_600_000
const utc = (year: number, month: number, day: number, hour = 0) => Date.UTC(year, month - 1, day, hour)

const params = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)
/** Review switches: force a touch on, whatever the date or the dice. */
export const christmasTest = {
  drop: params.get('drop') === '1',
  hat: params.get('hat') === '1',
  festive: params.get('festive') === '1',
}

const hashFrac = (n: number) => {
  const x = Math.sin(n * 91.7 + 47.3) * 43758.5453123
  return x - Math.floor(x)
}

/** The sleigh's season: 17 to 27 December (seasons.ts). */
export function christmasSeason(time: number) {
  const year = new Date(time).getUTCFullYear()
  return time >= utc(year, 12, 17) && time < utc(year, 12, 27)
}

/** Christmas Eve night, wherever in the world it's night (as seasons.ts). */
export function christmasEveNight(time: number) {
  const year = new Date(time).getUTCFullYear()
  return time >= utc(year, 12, 24, 15) && time < utc(year, 12, 25, 9)
}

/** The tree across the lake is up from 17 December until Twelfth Night (6 January). */
export function treeIsUp(time: number) {
  const year = new Date(time).getUTCFullYear()
  return time >= utc(year, 12, 17) || time < utc(year, 1, 6, 12)
}

/** Whether a sleigh loses something on its way over: about one in three. */
export function sleighDrops(id: number) {
  return christmasTest.drop || hashFrac(id * 3.3 + 1.9) < 0.34
}

/** Whether a train is strung with coloured lights: half of them in the season, all on Christmas Eve. */
export function festiveTrain(id: number, time: number) {
  if (christmasTest.festive) return true
  if (!christmasSeason(time)) return false
  return christmasEveNight(time) || hashFrac(id * 5.7 + 0.3) < 0.5
}

// The owl's hat: the first owl of a night in the season wears it. "A night"
// is the plan's: no other owl in the eight hours before. The plan is the same
// for everyone, so everyone's owl wears it at the same moment, and a replay
// from the morning card wears it again.
export const OWL_HAT_GAP = 8 * HOUR
const hatted = new Set<number>()

export function giveOwlHat(id: number) {
  hatted.add(id)
  if (hatted.size > 64) hatted.delete(hatted.values().next().value as number)
}

export function owlWearsHat(id: number) {
  return christmasTest.hat || hatted.has(id)
}

/**
 * The next local midnight going into 25 December at or after `from`, as a
 * world time; or null if none falls within a day. Local, because a far-off
 * church rings at the listener's midnight.
 */
export function christmasMidnightNear(from: number) {
  const date = new Date(from)
  const midnight = new Date(date.getFullYear(), 11, 25, 0, 0, 0, 0).getTime()
  return midnight >= from - DAY && midnight <= from + DAY ? midnight : null
}

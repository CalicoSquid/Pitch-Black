// YouTube chapters for a recorded night, read straight from the world plan.
// Pure: the same seed and time range always give the same chapters, so they
// are known before a single frame is rendered.
//
//   0:00 Nightfall
//   14:32 Rain rolls in
//   1:16:04 The night train
//
// YouTube's rules: the first chapter at 0:00, at least three, each at least
// ten seconds long. Moments closer together than that keep the first.

import { cardKind, nameOne } from './morningCard'
import { isNotable, isVeryRare, lifeFitsPhase, rareFitsPhase, type AlivePhase, type WorldPlan } from './worldPlan'

export type Chapter = { at: number; title: string; veryRare?: boolean }

const MIN_GAP = 10_000
const MIN_CHAPTERS = 3

const WEATHER_TITLES: Partial<Record<AlivePhase, string>> = {
  'rain-front': 'Rain rolls in',
  'cold-front': 'Snow begins',
  storm: 'Thunderstorm',
  sleet: 'Sleet',
  thundersnow: 'Thundersnow',
  ember: 'A fireball falls',
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export type ChapterOptions = {
  /**
   * A held sky (a recording with its weather picked): no weather chapters, and
   * only the moments that can show in that weather. `fire` keeps the lantern
   * walker away, as the page does.
   */
  held?: { phase: AlivePhase; fire?: boolean }
  /** Moments from outside the plan (the Christmas bells). */
  extra?: Chapter[]
}

export function chaptersFor(plan: WorldPlan, from: number, to: number, options: ChapterOptions = {}): Chapter[] {
  const moments: Chapter[] = [...(options.extra ?? []).filter((moment) => moment.at > from && moment.at < to)]
  const held = options.held

  if (!held) {
    for (let segment = plan.weatherAt(from); segment.startsAt < to; segment = plan.weatherAt(segment.endsAt)) {
      const title = segment.phase === 'rain' && segment.previousPhase === 'ember' ? 'Rain puts out the fire' : WEATHER_TITLES[segment.phase]
      if (title && segment.startsAt > from) moments.push({ at: segment.startsAt, title })
    }
  }

  for (const event of plan.eventsBetween(from, to)) {
    const kind = cardKind(event)
    if (!kind || !isNotable(event)) continue
    if (held && event.type === 'rare' && !rareFitsPhase(event.rare, held.phase)) continue
    if (held && event.type === 'life' && (!lifeFitsPhase(event.life.kind, held.phase) || (held.fire && event.life.kind === 'lantern'))) continue
    const veryRare = isVeryRare(event)
    moments.push({ at: event.at, title: capitalize(nameOne(kind)), ...(veryRare ? { veryRare } : {}) })
  }

  moments.sort((a, b) => a.at - b.at)
  const chapters: Chapter[] = [{ at: from, title: 'Nightfall' }]
  for (const moment of moments) {
    if (moment.at - chapters[chapters.length - 1].at < MIN_GAP) continue
    if (to - moment.at < MIN_GAP) break
    chapters.push(moment)
  }
  return chapters
}

/** "1:16:04" (or "14:32" in the first hour), counted from the start of the video. */
export function timestamp(offset: number) {
  const total = Math.max(0, Math.floor(offset / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

/** The chapter list as YouTube reads it in a description, or '' if too few to count. */
export function chapterText(chapters: Chapter[], from: number) {
  if (chapters.length < MIN_CHAPTERS) return ''
  return chapters.map((chapter) => `${timestamp(chapter.at - from)} ${chapter.title}`).join('\n')
}

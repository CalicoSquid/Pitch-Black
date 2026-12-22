// The words on the morning card. Pure: give it the night's notable events,
// which of them actually played on this screen, and a time formatter.
//
// "While you slept: 2 owls, the night train at 1:16am and the aurora at 4:40am."
// Anything the world did while the screen couldn't show it (tab closed or
// hidden, Pure Black) goes in a softer second line: your world kept going.

import type { RareEventKind } from '../layers/RareEventLayers'
import { SHOWERS, type ShowerId } from './meteorShowers'
import { isVeryRare, type AmbientLifeEventKind, type PlannedEvent } from './worldPlan'

export type CardKind = Exclude<RareEventKind, 'ground-fog'> | Exclude<AmbientLifeEventKind, 'airplane'> | ShowerId

export type CardPhrase = {
  kind: CardKind
  text: string
  veryRare: boolean
  firstAt: number
  count: number
  /** The first of them, for a replay. */
  event: PlannedEvent
}

export type MorningCardSummary = {
  from: number
  to: number
  seen: CardPhrase[]
  keptGoing: CardPhrase[]
  /** Kinds left out of a very long list, so the card stays a few lines. */
  seenMore: number
  keptGoingMore: number
}

const NAMES: Record<CardKind, { one: string; many: string }> = {
  owl: { one: 'an owl', many: 'owls' },
  'owl-army': { one: 'a parliament of owls', many: 'parliaments of owls' },
  'owl-ufo': { one: 'an owl taken by a UFO', many: 'owls taken by UFOs' },
  aurora: { one: 'the aurora', many: 'auroras' },
  supernova: { one: 'a supernova', many: 'supernovas' },
  'great-meteor': { one: 'a great meteor', many: 'great meteors' },
  'distant-storm': { one: 'a storm far away', many: 'storms far away' },
  'impossible-star': { one: 'the impossible star', many: 'impossible stars' },
  train: { one: 'the night train', many: 'night trains' },
  lantern: { one: 'someone passing with a lantern', many: 'lanterns passing' },
  sleigh: { one: 'a sleigh in the sky', many: 'sleighs in the sky' },
  fireworks: { one: 'fireworks far away', many: 'firework displays far away' },
  'snow-fox': { one: 'a fox in the snow', many: 'foxes in the snow' },
  // "14 Geminids", "a Geminid at 2:14am"
  ...Object.fromEntries(SHOWERS.map((shower) => [shower.id, { one: shower.one, many: shower.many }])) as Record<ShowerId, { one: string; many: string }>,
}

const MAX_PHRASES = 5

/** "an owl", "the night train": one of a kind, as the card names it. */
export function nameOne(kind: CardKind) {
  return NAMES[kind].one
}

export function cardKind(event: PlannedEvent): CardKind | null {
  if (event.type === 'rare') return event.rare === 'ground-fog' ? null : event.rare
  if (event.type === 'life') return event.life.kind === 'airplane' ? null : event.life.kind
  if (event.type === 'meteor') return event.meteor.shower
  return null
}

function phrases(events: PlannedEvent[], formatTime: (time: number) => string, withTimes: boolean) {
  const groups = new Map<CardKind, { first: PlannedEvent; count: number; veryRare: boolean }>()
  for (const event of events) {
    const kind = cardKind(event)
    if (!kind) continue
    const group = groups.get(kind)
    if (group) group.count += 1
    else groups.set(kind, { first: event, count: 1, veryRare: isVeryRare(event) })
  }
  const all: CardPhrase[] = [...groups.entries()].map(([kind, { first, count, veryRare }]) => {
    const name = NAMES[kind]
    const text = count === 1
      ? (withTimes ? `${name.one} at ${formatTime(first.at)}` : name.one)
      : `${count} ${name.many}`
    return { kind, text, veryRare, firstAt: first.at, count, event: first }
  })
  // Very rare sightings always make the card; then the most frequent; then told in time order.
  const kept = [...all]
    .sort((a, b) => Number(b.veryRare) - Number(a.veryRare) || b.count - a.count || a.firstAt - b.firstAt)
    .slice(0, MAX_PHRASES)
    .sort((a, b) => a.firstAt - b.firstAt)
  return { kept, more: all.length - kept.length }
}

export function summarizeNight(
  events: PlannedEvent[],
  played: ReadonlySet<number>,
  from: number,
  to: number,
  formatTime: (time: number) => string,
): MorningCardSummary {
  const inSpan = events.filter((event) => event.at >= from && event.at < to && cardKind(event) !== null)
  const seen = phrases(inSpan.filter((event) => played.has(event.id)), formatTime, true)
  const keptGoing = phrases(inSpan.filter((event) => !played.has(event.id)), formatTime, false)
  return { from, to, seen: seen.kept, keptGoing: keptGoing.kept, seenMore: seen.more, keptGoingMore: keptGoing.more }
}

/** "a, b and c" (with "and more" when the list was trimmed). */
export function joinPhrases(texts: string[], more = 0) {
  const parts = more > 0 ? [...texts, 'more'] : texts
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The card as plain sentences, for sharing. */
export function cardSentences(card: MorningCardSummary) {
  const seen = card.seen.length > 0 ? `${capitalize(joinPhrases(card.seen.map((p) => p.text), card.seenMore))}.` : null
  const keptGoing = card.keptGoing.length > 0
    ? `Your world kept going while you were away: ${joinPhrases(card.keptGoing.map((p) => p.text), card.keptGoingMore)}.`
    : null
  const still = seen === null && keptGoing === null ? 'A still night. Nothing stirred.' : null
  return { seen, keptGoing, still }
}

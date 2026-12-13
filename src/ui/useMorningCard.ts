import { useCallback, useEffect, useRef, useState } from 'react'
import { summarizeNight, type MorningCardSummary } from '../world/morningCard'
import { lastActive, lastCardSpan, markActive, playedIds, rememberCard } from '../world/nightLog'
import { worldClock } from '../world/worldClock'
import { getWorldPlan } from '../world/worldSeed'
import { formatCardTime } from './cardTime'

const HOUR = 60 * 60_000
/** This long without a tap or key press counts as a night's sleep. */
const QUIET = 3 * HOUR
/** The alarm ending wakes the card after a shorter sleep (a nap with an alarm). */
const ALARM_QUIET = HOUR
const MAX_SPAN = 3 * 24 * HOUR
/** While the alarm is brightening or ringing, the card waits its turn. */
const ALARM_BUSY = new Set(['dawn', 'holding', 'snoozed', 'finishing'])

function buildCard(from: number, to: number): MorningCardSummary {
  return summarizeNight(getWorldPlan().eventsBetween(from, to), playedIds(), from, to, formatCardTime)
}

/**
 * Decides when the morning card appears: on the first tap, key press or return
 * to the tab after three quiet hours, and when the sunrise alarm finishes.
 */
export function useMorningCard({ enabled, sunriseLifecycle }: { enabled: boolean; sunriseLifecycle: string }) {
  const [card, setCard] = useState<MorningCardSummary | null>(null)
  const pending = useRef<{ from: number } | null>(null)
  const alarmBusy = useRef(ALARM_BUSY.has(sunriseLifecycle))
  const enabledRef = useRef(enabled)

  const open = useCallback((from: number, to: number) => {
    rememberCard(from, to)
    setCard(buildCard(from, to))
  }, [])

  // The person is here: was this the end of a night?
  const noticeActivity = useCallback(() => {
    const now = worldClock.wallNow()
    const previous = lastActive()
    const woke = previous !== null && now - previous >= QUIET
    markActive(now, previous === null || woke)
    if (!woke || !enabledRef.current) return
    const from = Math.max(previous, now - MAX_SPAN)
    if (alarmBusy.current) pending.current = { from }
    else open(from, now)
  }, [open])

  useEffect(() => { enabledRef.current = enabled }, [enabled])

  useEffect(() => {
    // Opening the page counts as arriving: back after a closed night shows the card.
    noticeActivity()
    const onVisible = () => { if (document.visibilityState === 'visible') noticeActivity() }
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach((event) => window.addEventListener(event, noticeActivity, { passive: true }))
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      events.forEach((event) => window.removeEventListener(event, noticeActivity))
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [noticeActivity])

  useEffect(() => {
    const busy = ALARM_BUSY.has(sunriseLifecycle)
    const wasBusy = alarmBusy.current
    alarmBusy.current = busy
    if (busy || !wasBusy) return
    // The alarm just finished: that's a wake-up too.
    const now = worldClock.wallNow()
    const previous = lastActive()
    const from = pending.current?.from ?? (previous !== null && now - previous >= ALARM_QUIET ? previous : null)
    pending.current = null
    markActive(now, true)
    if (from !== null && enabledRef.current) open(Math.max(from, now - MAX_SPAN), now)
  }, [open, sunriseLifecycle])

  /** From More: the last card, or the last eight hours if there hasn't been one. */
  const openLatest = useCallback(() => {
    const now = worldClock.wallNow()
    const span = lastCardSpan() ?? { from: now - 8 * HOUR, to: now }
    setCard(buildCard(span.from, span.to))
  }, [])

  return { card, openLatest, close: useCallback(() => setCard(null), []) }
}

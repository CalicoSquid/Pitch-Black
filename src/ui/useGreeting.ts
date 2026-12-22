import { useEffect, useRef, useState } from 'react'
import { worldClock } from '../world/worldClock'

const GREETED_STORAGE_KEY = 'this-quiet-world-greeted-at'
const AGAIN_AFTER = 3 * 60 * 60_000
const FIRST_DELAY = 6_000
const RETURN_DELAY: [number, number] = [9_000, 16_000]
const RETRY_EVERY = 5_000
const TRIES = 7

/** What greets someone: a new visitor always gets the owl, if the sky allows it. */
export type Greeting = 'owl' | 'glimpse'

/**
 * The world says hello. Within seconds of opening, one small thing happens, so
 * nobody has to wait minutes to learn that this place is alive. Not part of
 * the night's plan: the morning card and the chapters don't count it.
 */
export function useGreeting(active: boolean, firstVisit: boolean, greet: (greeting: Greeting) => boolean) {
  const [isFirst] = useState(firstVisit)
  const done = useRef(false)

  useEffect(() => {
    if (!active || done.current || worldClock.manual) return
    let last = 0
    try { last = Number(window.localStorage.getItem(GREETED_STORAGE_KEY)) || 0 } catch { /* greet anyway */ }
    if (!isFirst && Math.abs(worldClock.wallNow() - last) < AGAIN_AFTER) return

    const greeting: Greeting = isFirst || Math.random() < 0.3 ? 'owl' : 'glimpse'
    let tries = 0
    let timer = 0
    const attempt = () => {
      tries += 1
      if (document.visibilityState === 'visible' && greet(greeting)) {
        done.current = true
        try { window.localStorage.setItem(GREETED_STORAGE_KEY, String(worldClock.wallNow())) } catch { /* fine */ }
        return
      }
      if (tries < TRIES) timer = worldClock.setTimeout(attempt, RETRY_EVERY)
    }
    timer = worldClock.setTimeout(attempt, isFirst ? FIRST_DELAY : RETURN_DELAY[0] + Math.random() * (RETURN_DELAY[1] - RETURN_DELAY[0]))
    return () => worldClock.clearTimeout(timer)
  }, [active, isFirst, greet])
}

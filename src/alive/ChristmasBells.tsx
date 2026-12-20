// When the far-off church bells ring (the sound is audio/christmasBells.ts):
// at the listener's midnight going into Christmas Day, if the page is open
// then. ?test=bells rings them as soon as sound is on, then every two minutes.

import { useEffect, useRef } from 'react'
import { playChristmasBells } from '../audio/christmasBells'
import { worldClock } from '../world/worldClock'
import { christmasMidnightNear } from '../world/christmas'

const LATE = 4_000
const TEST_EVERY = 120_000

/** Listens for midnight going into Christmas Day, and rings. */
export function ChristmasBells({ soundOn }: { soundOn: boolean }) {
  const soundRef = useRef(soundOn)
  useEffect(() => { soundRef.current = soundOn }, [soundOn])

  useEffect(() => {
    const test = new URLSearchParams(window.location.search).get('test') === 'bells'
    let rungFor = Number.NaN
    let nextTest = 0
    const check = () => {
      const now = worldClock.wallNow()
      if (test) {
        // As soon as there's sound to hear them with, then every two minutes.
        if (now >= nextTest && playChristmasBells(soundRef.current)) nextTest = now + TEST_EVERY
        return
      }
      const midnight = christmasMidnightNear(now)
      if (midnight === null || midnight === rungFor) return
      // Keep trying through the first seconds, in case the sound is still waking.
      if (now >= midnight && now - midnight < LATE && playChristmasBells(soundRef.current)) rungFor = midnight
    }
    const timer = worldClock.setInterval(check, 500)
    return () => worldClock.clearInterval(timer)
  }, [])

  return null
}

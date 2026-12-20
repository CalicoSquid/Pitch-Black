// When the far-off church bells ring (the sound is audio/christmasBells.ts):
// at the listener's midnight going into Christmas Day, if the page is open
// then. ?test=bells rings them every two minutes.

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
    const startedAt = worldClock.wallNow()
    const check = () => {
      const now = worldClock.wallNow()
      if (test) {
        const turn = Math.floor((now - startedAt - 3_000) / TEST_EVERY)
        if (turn >= 0 && turn !== rungFor) {
          rungFor = turn
          playChristmasBells(soundRef.current)
        }
        return
      }
      const midnight = christmasMidnightNear(now)
      if (midnight === null || midnight === rungFor) return
      if (now >= midnight && now - midnight < LATE) {
        rungFor = midnight
        playChristmasBells(soundRef.current)
      }
    }
    const timer = worldClock.setInterval(check, 500)
    return () => worldClock.clearInterval(timer)
  }, [])

  return null
}

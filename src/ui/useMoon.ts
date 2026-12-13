import { useEffect, useState } from 'react'
import { isSouthern, localTimeZone, moonAt, type MoonPhase } from '../world/moon'
import { worldClock } from '../world/worldClock'

const REFRESH = 10 * 60_000
const southern = isSouthern(localTimeZone())

/** Tonight's real moon, kept current while the page stays open. */
export function useMoon(): MoonPhase & { southern: boolean } {
  const [moon, setMoon] = useState(() => moonAt(worldClock.wallNow()))
  useEffect(() => {
    let timer = 0
    const refresh = () => {
      setMoon(moonAt(worldClock.wallNow()))
      timer = worldClock.setTimeout(refresh, REFRESH)
    }
    timer = worldClock.setTimeout(refresh, REFRESH)
    return () => worldClock.clearTimeout(timer)
  }, [])
  return { ...moon, southern }
}

import { useEffect, useState } from 'react'
import type { Scene } from '../types'
import { worldClock } from '../world/worldClock'
import { holdLandLight, lightTheLand } from '../world/landLight'

/**
 * ?test=elements: walks the three states through their hand-offs so the land
 * and water can be reviewed in one sitting. Rain fills the water, snow falls on
 * it and freezes the lake, fire melts it, rain puts the fire out, then calm.
 * Add &pace=N to run the schedule N times faster (snow and water still settle
 * at their own speed).
 */
const SCHEDULE: Array<{ scene: Scene; minutes: number }> = [
  { scene: 'calm', minutes: 0.5 },
  { scene: 'rain', minutes: 4 },
  { scene: 'snow', minutes: 6 },
  { scene: 'ember', minutes: 4 },
  { scene: 'rain', minutes: 2 },
  { scene: 'calm', minutes: 3 },
]

export function useElementsTest(enabled: boolean): Scene {
  const [scene, setScene] = useState<Scene>('calm')
  useEffect(() => {
    if (!enabled) return
    const pace = Math.max(0.1, Number(new URLSearchParams(window.location.search).get('pace')) || 1)
    const started = worldClock.now()
    let timer = 0
    const tick = () => {
      let elapsed = (worldClock.now() - started) * pace / 60_000
      const total = SCHEDULE.reduce((sum, step) => sum + step.minutes, 0)
      elapsed %= total
      for (const step of SCHEDULE) {
        if (elapsed < step.minutes) { setScene(step.scene); break }
        elapsed -= step.minutes
      }
      timer = worldClock.setTimeout(tick, 1000)
    }
    tick()
    return () => worldClock.clearTimeout(timer)
  }, [enabled])
  return enabled ? scene : 'calm'
}

/** ?test=reveal: lightning shows the hidden land every six seconds. */
export function useRevealTest(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let timer = 0
    const flash = () => {
      lightTheLand('lightning', 0.9)
      timer = worldClock.setTimeout(flash, 6_000)
    }
    timer = worldClock.setTimeout(flash, 3_000)
    return () => worldClock.clearTimeout(timer)
  }, [enabled])
}

/**
 * ?test=horizon: holds the hidden land lit so it can be looked at. &lit=0.5
 * sets how bright; &dawn=1 shows the sunrise palette instead.
 */
export function useHorizonTest(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const params = new URLSearchParams(window.location.search)
    const level = Math.max(0, Math.min(1, Number(params.get('lit') ?? 1)))
    const kind = params.get('dawn') === '1' ? 'dawn' : 'flash'
    let timer = 0
    const hold = () => {
      holdLandLight(kind, level)
      timer = worldClock.setTimeout(hold, 200)
    }
    hold()
    return () => worldClock.clearTimeout(timer)
  }, [enabled])
}

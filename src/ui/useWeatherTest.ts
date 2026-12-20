import { useEffect, useState } from 'react'
import type { Scene } from '../types'
import { worldClock } from '../world/worldClock'
import { buildMatureDrifts } from '../world/snowDrifts'

/**
 * ?test=weather&seq=NAME: one weather hand-off, played once from the top, so
 * each meeting of the elements can be reviewed on its own. Reload to replay.
 *
 *   fire-rain    a dry strike lights a fire, then rain comes to put it out
 *   fire-snow    a dry strike lights a fire, then snow falls on it
 *   rain-snow    rain, sleet, then snow on the wet ground
 *   snow-rain    deep snow, sleet, then rain on the banks
 *   thundersnow  a thunderstorm in the snow, strikes landing in the drifts
 *   dry-strike   rain, a storm, then a strike as it clears; later rain returns
 *   scar         a fire, left to burn out on its own, then snow and a thaw
 *   ember        the world's own ember spell: a fireball falls, the ground
 *                burns ten minutes, then the sky clears and it dies down
 *   ember-rain   the same, but rain rolls in and puts it out
 *
 * &pace=N runs the schedule N times faster (the materials keep their speed).
 */
export type WeatherTestSeq = 'fire-rain' | 'fire-snow' | 'rain-snow' | 'snow-rain' | 'thundersnow' | 'dry-strike' | 'scar' | 'ember' | 'ember-rain'

type Sky = 'calm' | 'rain' | 'snow' | 'sleet' | 'storm' | 'thundersnow' | 'ember'
type Step = { at: number; sky?: Sky; strike?: number; drifts?: boolean; thaw?: number }

const SEQUENCES: Record<WeatherTestSeq, Step[]> = {
  'fire-rain': [{ at: 0, sky: 'calm' }, { at: 4, strike: 0.46 }, { at: 50, sky: 'rain' }, { at: 230, sky: 'calm' }],
  'fire-snow': [{ at: 0, sky: 'calm' }, { at: 4, strike: 0.46 }, { at: 45, sky: 'snow' }, { at: 300, sky: 'calm', thaw: 12 }],
  'rain-snow': [{ at: 0, sky: 'rain' }, { at: 150, sky: 'sleet' }, { at: 220, sky: 'snow' }, { at: 480, sky: 'calm' }],
  'snow-rain': [{ at: 0, sky: 'snow', drifts: true }, { at: 60, sky: 'sleet' }, { at: 130, sky: 'rain' }, { at: 330, sky: 'calm' }],
  thundersnow: [{ at: 0, sky: 'thundersnow', drifts: true }, { at: 300, sky: 'calm', thaw: 12 }],
  'dry-strike': [{ at: 0, sky: 'rain' }, { at: 30, sky: 'storm' }, { at: 110, sky: 'calm' }, { at: 135, strike: 0.5 }, { at: 330, sky: 'rain' }, { at: 450, sky: 'calm' }],
  scar: [{ at: 0, sky: 'calm' }, { at: 4, strike: 0.5 }, { at: 420, sky: 'snow' }, { at: 560, sky: 'calm', thaw: 12 }],
  ember: [{ at: 0, sky: 'calm' }, { at: 4, sky: 'ember' }, { at: 600, sky: 'calm' }],
  'ember-rain': [{ at: 0, sky: 'calm' }, { at: 4, sky: 'ember' }, { at: 420, sky: 'calm' }, { at: 480, sky: 'rain' }, { at: 900, sky: 'calm' }],
}

const SEQ_NAMES = Object.keys(SEQUENCES) as WeatherTestSeq[]

export function readWeatherTestSeq(): WeatherTestSeq {
  const seq = new URLSearchParams(window.location.search).get('seq')
  return SEQ_NAMES.find((name) => name === seq) ?? 'fire-rain'
}

export type WeatherTestState = {
  scene: Scene
  sleet: boolean
  storm: boolean
  /** Bumps for each scripted strike; x is a share of the screen width. */
  strike: { id: number; x: number } | null
}

const IDLE: WeatherTestState = { scene: 'calm', sleet: false, storm: false, strike: null }

function stateFor(sky: Sky, strike: WeatherTestState['strike']): WeatherTestState {
  return {
    scene: sky === 'rain' || sky === 'sleet' || sky === 'storm' ? 'rain' : sky === 'snow' || sky === 'thundersnow' ? 'snow' : sky === 'ember' ? 'ember' : 'calm',
    sleet: sky === 'sleet',
    storm: sky === 'storm' || sky === 'thundersnow',
    strike,
  }
}

export function useWeatherTest(enabled: boolean, onThaw: (speed: number) => void): WeatherTestState {
  const [state, setState] = useState<WeatherTestState>(IDLE)
  useEffect(() => {
    if (!enabled) return
    const steps = SEQUENCES[readWeatherTestSeq()]
    const pace = Math.max(0.1, Number(new URLSearchParams(window.location.search).get('pace')) || 1)
    let sky: Sky = 'calm'
    let strike: WeatherTestState['strike'] = null
    const timers = steps.map((step, index) => worldClock.setTimeout(() => {
      if (step.drifts) buildMatureDrifts(window.innerHeight)
      if (step.thaw) onThaw(step.thaw)
      if (step.sky) sky = step.sky
      if (step.strike !== undefined) strike = { id: index + 1, x: step.strike }
      setState(stateFor(sky, strike))
    }, step.at * 1000 / pace + (index === 0 ? 400 : 0)))
    return () => timers.forEach((timer) => worldClock.clearTimeout(timer))
  }, [enabled, onThaw])
  return enabled ? state : IDLE
}

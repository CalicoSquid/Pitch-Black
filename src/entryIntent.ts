import type { LayerState, Scene } from './types'

export type PitchPreferences = {
  scene: Scene
  showClock: boolean
  soundOn: boolean
  volume: number
  aliveOn: boolean
  layers: LayerState
}

export type EntryMode = WeatherEntry | 'clock' | 'sunrise' | 'sleep-timer'

/** The doorway pages (/rain/, /storm/, /snow/, /fire/): hold that weather, keep the world going underneath. */
export type WeatherEntry = 'rain' | 'storm' | 'snow' | 'fire'
const WEATHER_ENTRIES: readonly string[] = ['rain', 'storm', 'snow', 'fire']

export function isWeatherEntry(entry: EntryMode | null): entry is WeatherEntry {
  return entry !== null && WEATHER_ENTRIES.includes(entry)
}

export function readEntryMode(search: string): EntryMode | null {
  const entry = new URLSearchParams(search).get('entry')
  if (entry !== null && WEATHER_ENTRIES.includes(entry)) return entry as WeatherEntry
  return entry === 'clock' || entry === 'sunrise' || entry === 'sleep-timer' ? entry : null
}

export function applyEntryMode(preferences: PitchPreferences, entryMode: EntryMode | null): PitchPreferences {
  // Picking a sky, as the sky chip does: the weather holds, the world's own
  // moments (owls, trains, the morning card) carry on underneath. Every sky
  // starts under the moon.
  const calmLayers = { moon: true, storm: false, fireflies: false }
  if (entryMode === 'rain') return { ...preferences, scene: 'rain', aliveOn: false, layers: calmLayers }
  if (entryMode === 'storm') return { ...preferences, scene: 'rain', aliveOn: false, layers: { ...calmLayers, storm: true } }
  if (entryMode === 'snow') return { ...preferences, scene: 'snow', aliveOn: false, layers: calmLayers }
  if (entryMode === 'fire') return { ...preferences, scene: 'ember', aliveOn: false, layers: calmLayers }
  if (entryMode === 'clock') return { ...preferences, showClock: true }
  return preferences
}

export function preferencesForEntryPersistence(
  current: PitchPreferences,
  saved: PitchPreferences,
  entryMode: EntryMode | null,
  worldClaimed: boolean,
  clockClaimed: boolean,
): PitchPreferences {
  const next = { ...current }
  if (isWeatherEntry(entryMode) && !worldClaimed) {
    next.scene = saved.scene
    next.aliveOn = saved.aliveOn
    next.layers = saved.layers
  }
  if (entryMode === 'clock' && !clockClaimed) next.showClock = saved.showClock
  return next
}

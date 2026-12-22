import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { LayerState, Scene } from '../types'
import type { RareEventKind, RareEventState } from '../layers/RareEventLayers'
import { pitchWorld } from '../world/worldState'
import { worldClock } from '../world/worldClock'
import { getWorldPlan } from '../world/worldSeed'
import type { Greeting } from '../ui/useGreeting'
import { findFoxStage } from '../layers/snowFox'
import { recordSighting } from '../world/nightLog'
import { christmasSeason, giveOwlHat, OWL_HAT_GAP } from '../world/christmas'
import {
  isClearSky,
  isHeroKind,
  isNotable,
  isStormy,
  lifeFitsPhase,
  RARE_DURATION,
  rareFitsPhase,
  skyFitsPhase,
  type AliveSkyEvent,
  type AlivePhase,
  type AmbientLifeEvent,
  type AmbientLifeEventKind,
  type PlannedEvent,
  type ShowerMeteor,
  type WeatherSegment,
} from '../world/worldPlan'

export type { AlivePhase, AliveSkyEvent, AmbientLifeEvent, AmbientLifeEventKind } from '../world/worldPlan'

/** A shower meteor on screen. Several can be up at once. */
export type ShowerMeteorOnScreen = ShowerMeteor & { id: number; replay?: number }

// The Alive world is now a player: what happens, and when, comes from this
// visitor's world plan (src/world/worldPlan.ts). This hook only shows it,
// keeping the few checks that depend on this particular screen: is the tab
// visible, is Pure Black on, which scene did the person pick, is the ground
// wet enough for fog, dry enough for fireflies.

type UseAliveWorldOptions = {
  enabled: boolean
  autonomous: boolean
  eventsEnabled: boolean
  scene: Scene
  manualStormActive: boolean
  manualMoonVisible: boolean
  setScene: Dispatch<SetStateAction<Scene>>
}

const SECOND = 1_000
/** A moment that was due this long ago was missed (tab asleep), not delayed. */
const LATE_TOLERANCE = 4 * SECOND
/** Wake at least this often, so a throttled tab catches up promptly. */
const MAX_WAIT = 30 * SECOND
/** A sighting or crossing still listed this long after its planned end is cleared. */
const STALE_GRACE = 60 * SECOND
const EMPTY_ALIVE_LAYERS: LayerState = { moon: false, storm: false, fireflies: false }

function isAliveRareMicroKind(kind: RareEventKind) {
  return kind === 'distant-storm' || kind === 'ground-fog' || kind === 'impossible-star' || kind === 'owl' || kind === 'owl-army' || kind === 'owl-ufo' || kind === 'sleigh' || kind === 'fireworks' || kind === 'snow-fox'
}

function averageSnowDepth() {
  const snow = pitchWorld.drifts
  if (snow.length < 3) return 0
  let total = 0
  const step = Math.max(1, Math.floor(snow.length / 36))
  let samples = 0
  for (let i = 1; i < snow.length - 1; i += step) {
    total += snow[i]
    samples += 1
  }
  return samples > 0 ? total / samples : 0
}

function canHostFireflies() {
  return pitchWorld.wetness < 0.30 && averageSnowDepth() < 8
}

function eventPhaseForManualWorld(scene: Scene, stormActive: boolean): AlivePhase {
  if (stormActive) return 'storm'
  if (scene === 'rain') return 'rain'
  if (scene === 'snow') return 'snow'
  return 'calm'
}

function sceneForAlivePhase(phase: AlivePhase): Scene {
  // Sleet is rain with the snow's wet flakes in it (App adds the flakes).
  if (phase === 'rain' || phase === 'storm' || phase === 'sleet') return 'rain'
  if (phase === 'snow' || phase === 'thundersnow') return 'snow'
  if (phase === 'ember') return 'ember'
  return 'calm'
}

function layersForAlivePhase(phase: AlivePhase): LayerState {
  return { moon: true, storm: isStormy(phase), fireflies: false }
}

export function useAliveWorld({
  enabled,
  autonomous,
  eventsEnabled,
  scene,
  manualStormActive,
  manualMoonVisible,
  setScene,
}: UseAliveWorldOptions) {
  const [phase, setPhase] = useState<AlivePhase>('calm')
  const [weatherSpeed, setWeatherSpeed] = useState(1)
  const [fireflyMultiplier, setFireflyMultiplier] = useState(1)
  const [eventFireflies, setEventFireflies] = useState(false)
  const [moonHalo, setMoonHalo] = useState(false)
  const [skyEvent, setSkyEvent] = useState<AliveSkyEvent | null>(null)
  // A dry front's lightning, landing in this world (x: share of the width).
  const [dryStrike, setDryStrike] = useState<{ id: number; x: number } | null>(null)
  const [aliveLayers, setAliveLayers] = useState<LayerState>(EMPTY_ALIVE_LAYERS)
  const [rareEvents, setRareEvents] = useState<RareEventState[]>([])
  const [ambientLifeEvents, setAmbientLifeEvents] = useState<AmbientLifeEvent[]>([])
  const [showerMeteors, setShowerMeteors] = useState<ShowerMeteorOnScreen[]>([])

  const aliveLayersRef = useRef<LayerState>(EMPTY_ALIVE_LAYERS)
  const rareEventsRef = useRef<RareEventState[]>([])
  const ambientLifeEventsRef = useRef<AmbientLifeEvent[]>([])
  const phaseRef = useRef<AlivePhase>('calm')
  const sceneRef = useRef<Scene>(scene)
  const autonomousRef = useRef(autonomous)
  const eventsEnabledRef = useRef(eventsEnabled)
  const manualStormActiveRef = useRef(manualStormActive)
  const manualMoonVisibleRef = useRef(manualMoonVisible)
  const replayRef = useRef<(event: PlannedEvent) => boolean>(() => false)
  const greetRef = useRef<(greeting: Greeting) => boolean>(() => false)

  // Publish committed controls before scheduler callbacks run.
  useLayoutEffect(() => {
    sceneRef.current = scene
    autonomousRef.current = autonomous
    eventsEnabledRef.current = eventsEnabled
    manualStormActiveRef.current = manualStormActive
    manualMoonVisibleRef.current = manualMoonVisible
  }, [scene, autonomous, eventsEnabled, manualStormActive, manualMoonVisible])

  const eventPhase = autonomous
    ? phase
    : eventPhaseForManualWorld(scene, manualStormActive)

  const patchAliveLayers = (patch: Partial<LayerState>) => {
    setAliveLayers((current) => {
      const next = { ...current, ...patch, moon: true }
      aliveLayersRef.current = next
      return next
    })
  }

  const completeRareEvent = useCallback((kind: RareEventKind, id: number) => {
    setRareEvents((current) => {
      const next = current.filter((event) => !(event.kind === kind && event.id === id))
      rareEventsRef.current = next
      return next
    })
  }, [])

  const completeAmbientLifeEvent = useCallback((kind: AmbientLifeEventKind, id: number) => {
    setAmbientLifeEvents((current) => {
      const next = current.filter((event) => !(event.kind === kind && event.id === id))
      ambientLifeEventsRef.current = next
      return next
    })
  }, [])

  // Black is the one deliberate escape hatch from the living world. Active
  // presentations disappear immediately; the world itself carries on.
  useEffect(() => {
    if (eventsEnabled) return
    rareEventsRef.current = []
    ambientLifeEventsRef.current = []
    // Clear the external scheduler snapshot at the explicit Black boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRareEvents([])
    setAmbientLifeEvents([])
    setShowerMeteors([])
    setSkyEvent(null)
    setMoonHalo(false)
    setFireflyMultiplier(1)
    setEventFireflies(false)
  }, [eventsEnabled])

  // The world keeps moving while the person has taken manual control.
  // Returning to Alive simply shows the weather that is happening now.
  useEffect(() => {
    if (!enabled || !autonomous) return
    const segment = getWorldPlan().weatherAt(worldClock.wallNow())
    phaseRef.current = segment.phase
    // Handing control back to Alive re-reads the world plan, an external system.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPhase(segment.phase)
    setWeatherSpeed(segment.weatherSpeed)

    const nextLayers = layersForAlivePhase(segment.phase)
    aliveLayersRef.current = nextLayers
    setAliveLayers(nextLayers)
    setMoonHalo(false)
    setFireflyMultiplier(1)
    setEventFireflies(false)
    setScene(sceneForAlivePhase(segment.phase))
  }, [autonomous, enabled, setScene])

  useEffect(() => {
    if (!enabled) {
      aliveLayersRef.current = EMPTY_ALIVE_LAYERS
      rareEventsRef.current = []
      ambientLifeEventsRef.current = []
      // Disabling the engine synchronizes its externally scheduled presentation.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAliveLayers(EMPTY_ALIVE_LAYERS)
      setMoonHalo(false)
      setFireflyMultiplier(1)
      setEventFireflies(false)
      setSkyEvent(null)
      setRareEvents([])
      setAmbientLifeEvents([])
      setShowerMeteors([])
      return
    }

    const plan = getWorldPlan()
    let tickTimer = 0
    let microEndTimer = 0
    let ambientExitTimer = 0
    let disposed = false
    const meteorTimers = new Set<number>()
    const meteorTimeout = (callback: () => void, delay: number) => {
      const timer = worldClock.setTimeout(() => {
        meteorTimers.delete(timer)
        callback()
      }, delay)
      meteorTimers.add(timer)
    }
    let shownWeather = ''
    let cursor = worldClock.wallNow()
    const presented = new Set<number>()
    // Planned end of everything on screen. Layers report when they finish, but a
    // layer that never got to draw (tab asleep, a long jump in world time) must
    // not hold the sky forever: the plan knows when each one should be over.
    const plannedEnd = new Map<number, number>()

    const currentEventPhase = () => autonomousRef.current
      ? phaseRef.current
      : eventPhaseForManualWorld(sceneRef.current, manualStormActiveRef.current)

    const moonVisibleForEvents = () => autonomousRef.current || manualMoonVisibleRef.current

    const emitSkyEvent = (event: Omit<AliveSkyEvent, 'id'>, id: number) => {
      if (!eventsEnabledRef.current) return false
      if (event.kind === 'moon-veil' && !moonVisibleForEvents()) return false
      setSkyEvent({ ...event, id })
      return true
    }

    const clearRoutineMicroPresentation = () => {
      worldClock.clearTimeout(microEndTimer)
      setSkyEvent(null)
      setMoonHalo(false)
      setFireflyMultiplier(1)
      setEventFireflies(false)
    }

    const emitRareEvent = (kind: RareEventKind, id: number) => {
      if (!eventsEnabledRef.current) return false
      const current = rareEventsRef.current

      // Hero sightings own the moment. The plan already keeps sightings apart;
      // this guards the moments when a layer is still finishing its fade.
      if (isAliveRareMicroKind(kind) && current.some((event) => isAliveRareMicroKind(event.kind) || isHeroKind(event.kind))) {
        return false
      }
      if (isHeroKind(kind) && current.some((event) => event.kind === kind)) {
        return false
      }

      clearRoutineMicroPresentation()
      // Aurora and Great Meteor clear long crossings so their large
      // compositions own the screen. Supernova is compact enough to share it.
      if ((kind === 'aurora' || kind === 'great-meteor') && ambientLifeEventsRef.current.length > 0) {
        const cancelledAt = worldClock.wallNow()
        const exiting = ambientLifeEventsRef.current.map((event) => ({ ...event, cancelledAt }))
        ambientLifeEventsRef.current = exiting
        setAmbientLifeEvents(exiting)
        worldClock.clearTimeout(ambientExitTimer)
        ambientExitTimer = worldClock.setTimeout(() => {
          const next = ambientLifeEventsRef.current.filter((event) => event.cancelledAt !== cancelledAt)
          ambientLifeEventsRef.current = next
          setAmbientLifeEvents(next)
        }, 1_600)
      }
      const event = { kind, id }
      const base = isHeroKind(kind)
        ? current.filter((activeEvent) => !isAliveRareMicroKind(activeEvent.kind))
        : current
      const next = [...base, event]
      rareEventsRef.current = next
      setRareEvents(next)
      return true
    }

    const emitAmbientLifeEvent = (event: AmbientLifeEvent) => {
      if (!eventsEnabledRef.current) return false
      // One crossing at a time, so each one stays legible.
      if (ambientLifeEventsRef.current.length > 0) return false
      const next = [...ambientLifeEventsRef.current, event]
      ambientLifeEventsRef.current = next
      setAmbientLifeEvents(next)
      return true
    }

    // Shower meteors don't take turns: they come when they come, over whatever
    // else is in the sky, and each tidies itself away when it's done.
    const emitShowerMeteor = (meteor: ShowerMeteorOnScreen, lasts: number) => {
      if (!eventsEnabledRef.current) return false
      setShowerMeteors((current) => [...current.filter((shown) => shown.id !== meteor.id), meteor])
      meteorTimeout(() => {
        setShowerMeteors((current) => current.filter((shown) => shown !== meteor))
      }, lasts + 400)
      return true
    }

    const applyWeather = (segment: WeatherSegment) => {
      phaseRef.current = segment.phase
      setPhase(segment.phase)
      setWeatherSpeed(segment.weatherSpeed)
      if (autonomousRef.current) {
        setMoonHalo(false)
        setFireflyMultiplier(1)
        setEventFireflies(false)
        setScene(sceneForAlivePhase(segment.phase))
      }
      patchAliveLayers({ storm: isStormy(segment.phase), fireflies: false })
    }

    // Show one planned moment, if this screen can. Anything it can't show is
    // simply missed: the world doesn't hold events back for later.
    // In the season, the first owl of a night wears a Santa hat (christmas.ts).
    const dressForSeason = (event: PlannedEvent) => {
      if (event.type !== 'rare' || event.rare !== 'owl' || !christmasSeason(event.at)) return
      const earlier = plan.eventsBetween(event.at - OWL_HAT_GAP, event.at)
      if (!earlier.some((other) => other.type === 'rare' && other.rare === 'owl')) giveOwlHat(event.id)
    }

    const present = (event: PlannedEvent, now: number) => {
      if (presented.has(event.id)) return
      presented.add(event.id)
      if (!eventsEnabledRef.current || document.visibilityState !== 'visible') return
      const shownPhase = currentEventPhase()

      if (event.type === 'life') {
        // Crossings can be joined part-way: open the page mid-train and you
        // see the rest of the train.
        const over = event.life.cancelledAt ?? event.endsAt
        if (now >= over) return
        if (!lifeFitsPhase(event.life.kind, shownPhase)) return
        if (event.life.kind === 'lantern' && sceneRef.current === 'ember') return
        const { cancelledAt: _plannedExit, ...life } = event.life
        void _plannedExit // A hero arriving clears it live, through emitRareEvent.
        if (emitAmbientLifeEvent({ ...life, id: event.id })) {
          plannedEnd.set(event.id, event.endsAt)
          if (isNotable(event)) recordSighting(event.id, event.at)
        }
        return
      }

      if (now - event.at > LATE_TOLERANCE) return

      if (event.type === 'sky' && event.sky.kind === 'dry-strike') {
        // Weather, not a sighting: it lands whatever else is on screen, but
        // only in the world's own weather, not under a sky someone picked.
        if (autonomousRef.current) setDryStrike({ id: event.id, x: (event.sky.startX ?? 50) / 100 })
        return
      }

      if (event.type === 'meteor') {
        // Cloud you picked hides them; a hero sighting has the sky to itself.
        if (!skyFitsPhase('shooting-star', shownPhase)) return
        if (rareEventsRef.current.some((shown) => isHeroKind(shown.kind))) return
        if (emitShowerMeteor({ ...event.meteor, id: event.id }, event.meteor.duration)) recordSighting(event.id, event.at)
        return
      }

      if (event.type === 'rare') {
        if (!rareFitsPhase(event.rare, shownPhase)) return
        if (event.rare === 'ground-fog' && (!autonomousRef.current || pitchWorld.wetness < 0.10)) return
        // No bank deep enough on this screen (the page only just opened, say): no fox.
        if (event.rare === 'snow-fox' && !findFoxStage(window.innerWidth)) return
        dressForSeason(event)
        if (emitRareEvent(event.rare, event.id)) {
          plannedEnd.set(event.id, event.endsAt)
          if (isNotable(event)) recordSighting(event.id, event.at)
        }
        return
      }

      // The routine small moments step aside while a rare sighting plays.
      if (rareEventsRef.current.length > 0) return

      if (event.type === 'sky') {
        if (!skyFitsPhase(event.sky.kind, shownPhase)) return
        clearRoutineMicroPresentation()
        emitSkyEvent(event.sky, event.id)
        return
      }

      if (!isClearSky(shownPhase)) return
      if (event.type === 'halo') {
        if (!moonVisibleForEvents()) return
        clearRoutineMicroPresentation()
        setMoonHalo(true)
        microEndTimer = worldClock.setTimeout(() => setMoonHalo(false), Math.max(0, event.endsAt - now))
        return
      }

      if (!canHostFireflies()) return
      clearRoutineMicroPresentation()
      setEventFireflies(true)
      setFireflyMultiplier(event.multiplier)
      microEndTimer = worldClock.setTimeout(() => {
        setFireflyMultiplier(1)
        setEventFireflies(false)
      }, Math.max(0, event.endsAt - now))
    }

    const clearStale = (now: number) => {
      const stale = (id: number) => (plannedEnd.get(id) ?? Number.POSITIVE_INFINITY) + STALE_GRACE < now
      if (rareEventsRef.current.some((event) => stale(event.id))) {
        const next = rareEventsRef.current.filter((event) => !stale(event.id))
        rareEventsRef.current = next
        setRareEvents(next)
      }
      if (ambientLifeEventsRef.current.some((event) => stale(event.id))) {
        const next = ambientLifeEventsRef.current.filter((event) => !stale(event.id))
        ambientLifeEventsRef.current = next
        setAmbientLifeEvents(next)
      }
      for (const [id, end] of plannedEnd) if (end + STALE_GRACE < now) plannedEnd.delete(id)
    }

    function tick() {
      if (disposed) return
      worldClock.clearTimeout(tickTimer)
      const now = worldClock.wallNow()
      clearStale(now)

      const segment = plan.weatherAt(now)
      // Calm runs on across tides; only a real change of weather is applied.
      const weatherKey = `${segment.phase}:${segment.weatherSpeed}`
      if (weatherKey !== shownWeather) {
        shownWeather = weatherKey
        applyWeather(segment)
      }

      if (now >= cursor) {
        for (const event of plan.eventsBetween(cursor, now + 1)) present(event, now)
        cursor = now + 1
      }
      if (presented.size > 512) presented.clear() // ids already behind the cursor never return

      const upcoming = plan.eventsBetween(cursor, now + MAX_WAIT)[0]
      const wakeAt = Math.min(segment.endsAt, upcoming?.at ?? Number.POSITIVE_INFINITY, now + MAX_WAIT)
      tickTimer = worldClock.setTimeout(tick, Math.max(0, wakeAt - now))
    }

    // A moment from the morning card, shown again now. It keeps its id, so the
    // owl perches where it perched; it isn't a sighting, and it takes the stage
    // from whatever is on screen, because someone just asked for it.
    let replays = 0
    replayRef.current = (event) => {
      if (!eventsEnabledRef.current) return false
      const now = worldClock.wallNow()
      replays += 1
      if (event.type === 'rare') {
        if (event.rare === 'snow-fox') return false // needs the snow he was in
        rareEventsRef.current = []
        dressForSeason(event)
        if (!emitRareEvent(event.rare, event.id)) return false
        const next = rareEventsRef.current.map((shown) => shown.id === event.id ? { ...shown, replay: replays } : shown)
        rareEventsRef.current = next
        setRareEvents(next)
        plannedEnd.set(event.id, now + RARE_DURATION[event.rare])
        return true
      }
      if (event.type === 'life') {
        ambientLifeEventsRef.current = []
        const { cancelledAt: _plannedExit, ...life } = event.life
        void _plannedExit
        if (!emitAmbientLifeEvent({ ...life, id: event.id, startedAt: now, replay: replays })) return false
        plannedEnd.set(event.id, now + (life.duration ?? 0))
        return true
      }
      if (event.type === 'meteor') {
        // One meteor is gone in a blink: replay it with the few that followed it.
        const following = plan.eventsBetween(event.at, event.at + 4 * 60_000).filter((next) => next.type === 'meteor').slice(0, 5)
        for (const next of following) {
          if (next.type !== 'meteor') continue
          const delay = next.at - event.at
          meteorTimeout(() => emitShowerMeteor({ ...next.meteor, id: next.id, replay: replays }, next.meteor.duration), Math.min(delay, 2_500 * following.indexOf(next)))
        }
        return true
      }
      return false
    }

    // A hello for whoever just opened the page (useGreeting). It gives way to
    // anything already happening, and it isn't a sighting.
    greetRef.current = (greeting) => {
      if (!eventsEnabledRef.current || sceneRef.current === 'ember') return false
      if (rareEventsRef.current.length > 0 || ambientLifeEventsRef.current.length > 0) return false
      const shownPhase = currentEventPhase()
      const now = worldClock.wallNow()
      const id = -Math.floor(now / 1_000) // the plan's own ids are never negative
      if (greeting === 'owl' && rareFitsPhase('owl', shownPhase)) {
        if (christmasSeason(now)) giveOwlHat(id)
        if (!emitRareEvent('owl', id)) return false
        plannedEnd.set(id, now + RARE_DURATION.owl)
        return true
      }
      if (skyFitsPhase('shooting-star', shownPhase)) {
        const direction = Math.random() < 0.5 ? 1 : -1
        clearRoutineMicroPresentation()
        return emitSkyEvent({
          kind: 'shooting-star',
          startX: direction > 0 ? 14 + Math.random() * 20 : 66 + Math.random() * 20,
          startY: 8 + Math.random() * 10,
          travelX: direction * (52 + Math.random() * 20),
          travelY: 34 + Math.random() * 20,
          duration: 2_400,
          direction,
        }, id)
      }
      // Under rain: one silent flash far off, and for a moment the land is there.
      if (skyFitsPhase('depth-flash', shownPhase)) {
        clearRoutineMicroPresentation()
        return emitSkyEvent({ kind: 'depth-flash', duration: 1_200 }, id)
      }
      return false
    }

    // Arriving mid-crossing: anything still under way joins in progress.
    const openedAt = worldClock.wallNow()
    for (const event of plan.worldAt(openedAt).active) {
      if (event.type === 'life') present(event, openedAt)
    }
    tick()

    const syncAfterVisibilityChange = () => {
      if (document.visibilityState === 'visible') tick()
    }
    window.addEventListener('pageshow', syncAfterVisibilityChange)
    document.addEventListener('visibilitychange', syncAfterVisibilityChange)

    return () => {
      disposed = true
      replayRef.current = () => false
      greetRef.current = () => false
      worldClock.clearTimeout(tickTimer)
      worldClock.clearTimeout(microEndTimer)
      worldClock.clearTimeout(ambientExitTimer)
      for (const timer of meteorTimers) worldClock.clearTimeout(timer)
      window.removeEventListener('pageshow', syncAfterVisibilityChange)
      document.removeEventListener('visibilitychange', syncAfterVisibilityChange)
      aliveLayersRef.current = EMPTY_ALIVE_LAYERS
      rareEventsRef.current = []
      ambientLifeEventsRef.current = []
      setAliveLayers(EMPTY_ALIVE_LAYERS)
      setMoonHalo(false)
      setFireflyMultiplier(1)
      setEventFireflies(false)
      setSkyEvent(null)
      setRareEvents([])
      setAmbientLifeEvents([])
      setShowerMeteors([])
    }
  }, [enabled, setScene])

  /** Show one of tonight's moments again, now. False if the screen can't (Pure Black). */
  const replay = useCallback((event: PlannedEvent) => replayRef.current(event), [])

  /** Say hello to someone who just arrived. False if this sky has no room for it. */
  const greet = useCallback((greeting: Greeting) => greetRef.current(greeting), [])

  return {
    replay,
    greet,
    phase,
    eventPhase,
    weatherSpeed,
    fireflyMultiplier,
    eventFireflies,
    moonHalo,
    skyEvent,
    dryStrike,
    aliveLayers,
    rareEvents,
    completeRareEvent,
    ambientLifeEvents,
    completeAmbientLifeEvent,
    showerMeteors,
  }
}

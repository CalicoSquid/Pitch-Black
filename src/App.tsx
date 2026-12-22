import { shoreTest } from './world/shoreLife'
import { canSendLantern, sendLantern, sendUpBalloon, useSharedSky } from './world/sharedSky'
import { useLanternNotes } from './ui/useLanternNotes'
import { isVisitorsOwnWorld } from './world/worldSeed'
import { FireBalloonLayer } from './layers/FireBalloonLayer'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Circle, Moon, Snowflake, CloudRain, CloudLightning, MoonStar, Flame, Sparkles, Volume2, VolumeX, Orbit } from 'lucide-react'
import './App.css'
import { AliveSkyEvents, ShowerMeteors } from './alive/AliveSkyEvents'
import { AliveNightSky } from './alive/AliveNightSky'
import { AliveAmbience } from './alive/AliveAmbience'
import { ChristmasBells } from './alive/ChristmasBells'
import { AmbientLifeLayer } from './alive/AmbientLifeLayer'
import { useAliveWorld } from './alive/useAliveWorld'
import type { AlivePhase, AliveSkyEvent, AmbientLifeEvent, ShowerMeteorOnScreen } from './alive/useAliveWorld'
import type { LayerKey, LayerState, Scene } from './types'
import { applyEntryMode, isWeatherEntry, preferencesForEntryPersistence, readEntryMode, type PitchPreferences } from './entryIntent'
import {
  fadePitchAudioToSilence,
  restorePitchAudioFade,
  setPitchAudioDawnMix,
  setPitchAudioMuted,
  setPitchAudioVolume,
  suspendPitchAudio,
  unlockPitchAudio, PITCH_AUDIO_READY_EVENT } from './audio/pitchAudio'
import { warmPitchAudioBank } from './audio/audioAssets'
import { useIdleControls } from './hooks/useIdleControls'
import { FirefliesLayer } from './layers/FirefliesLayer'
import { GlobalMoon } from './layers/GlobalMoon'
import { NightLandLayer } from './layers/NightLandLayer'
import { useElementsTest, useHorizonTest, useRevealTest } from './ui/useElementsTest'
import { StormLayer } from './layers/StormLayer'
import { WaterLifeLayer } from './layers/WaterLifeLayer'
import { RareGroundEventLayer, RareSkyEventLayer } from './layers/RareEventLayers'
import type { RareEventState } from './layers/RareEventLayers'
import { EmberScene } from './scenes/EmberScene'
import { RainScene } from './scenes/RainScene'
import { SnowScene } from './scenes/SnowScene'
import { WorldBaseScene } from './scenes/WorldBaseScene'
import { pitchWorld, saveWorld } from './world/worldState'
import { ClockDisplay } from './ui/ClockDisplay'
import { SnowFoxLayer } from './layers/SnowFoxLayer'
import { GoodNight } from './ui/GoodNight'
import { useGreeting } from './ui/useGreeting'
import { restScene } from './rendering/canvasBudget'
import { SleepTimerDialog } from './ui/SleepTimerDialog'
import { MorningCardDialog } from './ui/MorningCard'
import { useMoon } from './ui/useMoon'
import { useMorningCard } from './ui/useMorningCard'
import { SunriseDialog, SunriseWakeActions } from './sunrise/SunriseDialog'
import { SunriseLayer } from './sunrise/SunriseLayer'
import { useSunriseAlarm } from './sunrise/useSunriseAlarm'
import { realClock, worldClock } from './world/worldClock'
import { buildMatureDrifts, snowTest } from './world/snowDrifts'
import { useWeatherTest } from './ui/useWeatherTest'
import { owlPerch } from './world/distantLandscape'
import { useShowerNote } from './ui/useShowerNote'
import { embedded, recording, recordingSound } from './recordMode'
import { installRecordingAudio } from './audio/recordAudio'

if (recordingSound) installRecordingAudio()

type WakeLockSentinelLike = {
  release: () => Promise<void>
  addEventListener: (type: 'release', listener: () => void) => void
}

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>
  }
}

function isOwlEvent(kind: string) {
  return kind === 'owl' || kind === 'owl-army' || kind === 'owl-ufo'
}

type VisualTestMode = 'fog' | 'storm' | 'moon-veil' | 'owl' | 'owl-army' | 'owl-ufo' | 'aurora' | 'supernova' | 'train' | 'lantern' | 'night' | 'rain' | 'heavy-rain' | 'snow-fade' | 'meteor' | 'meteor-shower' | 'lotus' | 'bubbles' | 'land' | 'elements' | 'reveal' | 'horizon' | 'cabin' | 'balloons' | 'great-meteor' | 'fireballs' | 'owl-eyes' | 'impossible-star' | 'distant-storm' | 'snow-drifts' | 'weather' | 'sleigh' | 'fireworks'

const PREFERENCES_STORAGE_KEY = 'pitchblack-preferences-v2'
const FIRST_VISIT_STORAGE_KEY = 'this-quiet-world-welcomed-v2'
// '0' once someone turns Keep screen on off: it stays off until they turn it on.
const KEEP_AWAKE_STORAGE_KEY = 'this-quiet-world-keep-awake'
const SLEEP_FADE_MS = 60_000

// The page opens on the world, already running, with sound waiting for the
// first tap (browsers allow nothing sooner). Nothing to press to start.
const DEFAULT_PREFERENCES: PitchPreferences = {
  scene: 'black',
  showClock: false,
  soundOn: true,
  volume: 1,
  aliveOn: true,
  layers: { moon: false, storm: false, fireflies: false },
}

/**
 * Before v2 every visit saved its settings on load, so most saved settings are
 * just the old opening (Pure Black, Alive off, muted) that nobody chose. Those
 * open the living world like a first visit; anything else was a real choice.
 */
function isUntouchedOldOpening(saved: Partial<PitchPreferences>) {
  return saved.scene === 'black' && saved.aliveOn === false && saved.soundOn === false && saved.showClock === false
    && (saved.volume === undefined || saved.volume === 1)
    && !saved.layers?.moon && !saved.layers?.storm && !saved.layers?.fireflies
}

function readVisualTestMode(): VisualTestMode | null {
  if (typeof window === 'undefined') return null
  const test = new URLSearchParams(window.location.search).get('test')
  return test === 'fog' || test === 'storm' || test === 'moon-veil' || test === 'owl' || test === 'owl-army' || test === 'owl-ufo' || test === 'aurora' || test === 'supernova' || test === 'train' || test === 'lantern' || test === 'night' || test === 'rain' || test === 'heavy-rain' || test === 'snow-fade' || test === 'meteor' || test === 'meteor-shower' || test === 'lotus' || test === 'bubbles' || test === 'land' || test === 'elements' || test === 'reveal' || test === 'horizon' || test === 'cabin' || test === 'balloons' || test === 'great-meteor' || test === 'fireballs' || test === 'owl-eyes' || test === 'impossible-star' || test === 'distant-storm' || test === 'snow-drifts' || test === 'weather' || test === 'sleigh' || test === 'fireworks' ? test : null
}

/** ?test=weather: the thaw runs faster once a sequence lets the snow go. */
const setTestThawSpeed = (speed: number) => { snowTest.thawSpeed = speed }

type OwlEyesStim = 'balloon' | 'meteor' | 'flash' | 'idle'
const OWL_EYES_STIMS: readonly OwlEyesStim[] = ['balloon', 'meteor', 'flash', 'idle']

/** ?test=owl-eyes&stim=balloon|meteor|flash|idle holds one; otherwise they take turns. */
function readOwlEyesStim(): OwlEyesStim | null {
  if (typeof window === 'undefined') return null
  const stim = new URLSearchParams(window.location.search).get('stim')
  return OWL_EYES_STIMS.find((s) => s === stim) ?? null
}

function readLanternTestOptions() {
  if (typeof window === 'undefined') return { reaction: null, weather: null } as const
  const params = new URLSearchParams(window.location.search)
  const reaction = params.get('reaction')
  const weather = params.get('weather')
  return {
    reaction: reaction === 'owl' || reaction === 'lightning' || reaction === 'train' || reaction === 'strike' ? reaction : null,
    weather: weather === 'rain' || weather === 'snow' || weather === 'ember' ? weather : null,
  } as const
}

function readSharedWorld(): Partial<PitchPreferences> | null {
  if (typeof window === 'undefined') return null

  const params = new URLSearchParams(window.location.search)
  const world = params.get('world')
  if (world !== 'black' && world !== 'snow' && world !== 'rain' && world !== 'ember') return null

  const sharedAliveOn = params.get('alive') === '1'
  return {
    scene: world,
    aliveOn: sharedAliveOn,
    showClock: params.get('clock') === '1',
    soundOn: recordingSound,
    layers: sharedAliveOn
      ? { moon: false, storm: false, fireflies: false }
      : {
          moon: params.get('moon') === '1',
          storm: params.get('storm') === '1',
          fireflies: params.get('fireflies') === '1',
        },
  }
}

function loadPreferences(): PitchPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES

  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY)
    if (!raw) {
      const shared = readSharedWorld()
      return shared
        ? { ...DEFAULT_PREFERENCES, ...shared, layers: shared.layers ?? DEFAULT_PREFERENCES.layers }
        : DEFAULT_PREFERENCES
    }
    const saved = JSON.parse(raw) as Partial<PitchPreferences>
    if (isUntouchedOldOpening(saved)) {
      const shared = readSharedWorld()
      return shared
        ? { ...DEFAULT_PREFERENCES, ...shared, layers: shared.layers ?? DEFAULT_PREFERENCES.layers }
        : DEFAULT_PREFERENCES
    }
    const savedAliveOn = typeof saved.aliveOn === 'boolean' ? saved.aliveOn : DEFAULT_PREFERENCES.aliveOn
    const validScene: Scene =
      saved.scene === 'black' || saved.scene === 'snow' || saved.scene === 'rain' || saved.scene === 'ember' || (saved.scene === 'calm' && savedAliveOn)
        ? saved.scene
        : DEFAULT_PREFERENCES.scene
    const savedVolume = typeof saved.volume === 'number' ? saved.volume : DEFAULT_PREFERENCES.volume

    const preferences: PitchPreferences = {
      scene: validScene,
      showClock: typeof saved.showClock === 'boolean' ? saved.showClock : DEFAULT_PREFERENCES.showClock,
      soundOn: typeof saved.soundOn === 'boolean' ? saved.soundOn : DEFAULT_PREFERENCES.soundOn,
      volume: Math.min(1, Math.max(0, savedVolume)),
      aliveOn: savedAliveOn,
      layers: savedAliveOn
        ? { moon: false, storm: false, fireflies: false }
        : {
            moon: typeof saved.layers?.moon === 'boolean' ? saved.layers.moon : DEFAULT_PREFERENCES.layers.moon,
            storm: typeof saved.layers?.storm === 'boolean' ? saved.layers.storm : DEFAULT_PREFERENCES.layers.storm,
            fireflies: typeof saved.layers?.fireflies === 'boolean' ? saved.layers.fireflies : DEFAULT_PREFERENCES.layers.fireflies,
          },
    }

    const shared = readSharedWorld()
    return shared
      ? { ...preferences, ...shared, layers: shared.layers ?? preferences.layers }
      : preferences
  } catch {
    const shared = readSharedWorld()
    return shared
      ? { ...DEFAULT_PREFERENCES, ...shared, layers: shared.layers ?? DEFAULT_PREFERENCES.layers }
      : DEFAULT_PREFERENCES
  }
}

/** A word for what this world's sky is doing, on the sky chip. */
const SKY_WORDS: Record<AlivePhase, string> = {
  calm: 'clear',
  'rain-front': 'rain coming',
  rain: 'rain',
  storm: 'storm',
  clearing: 'clearing',
  'cold-front': 'snow coming',
  snow: 'snow',
  sleet: 'sleet',
  thundersnow: 'thundersnow',
  ember: 'embers',
}

function formatSleepRemaining(milliseconds: number) {
  const totalMinutes = Math.max(1, Math.ceil(milliseconds / 60_000))
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

function formatUtilityWakeTime(timestamp: number, now = worldClock.wallNow()) {
  const wake = new Date(timestamp)
  const today = new Date(now)
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(wake)
  if (wake.toDateString() === today.toDateString()) return `Today, ${time}`
  if (wake.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${time}`
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(wake)
  return `${date}, ${time}`
}

function App() {
  const testMode = readVisualTestMode()
  const lanternTest = testMode === 'lantern' ? readLanternTestOptions() : { reaction: null, weather: null }
  useEffect(() => { shoreTest.eyes = testMode === 'train' }, [testMode])
  // The shared sky: real people only, so no test, recording or borrowed night joins it.
  const sharedSkyOn = testMode === null && !recording && !embedded && isVisitorsOwnWorld()
  useSharedSky(sharedSkyOn)
  const [lanternSentAt, setLanternSentAt] = useState<number | null>(null)
  // Press and hold the sky: a warm glow gathers under the finger, then lifts
  // away as your own lantern.
  const [holdGlow, setHoldGlow] = useState<{ id: number; x: number; y: number; phase: 'gathering' | 'released' | 'fizzle' } | null>(null)
  const holdRef = useRef<{ id: number; x: number; y: number; showTimer: number; releaseTimer: number; released: boolean } | null>(null)
  const holdIdRef = useRef(0)
  const holdAllowedRef = useRef(false)
  useEffect(() => {
    if (testMode !== 'balloons') return
    // A stand-in sky for checking the look: four others, and one of your own.
    for (let i = 0; i < 4; i++) sendUpBalloon('far', 'here', i * 2_500)
    sendUpBalloon('near', 'sent', 1_500)
  }, [testMode])
  const [entryMode] = useState(() => typeof window === 'undefined' ? null : readEntryMode(window.location.search))
  const [initialPreferences] = useState(loadPreferences)
  // The live window on a doorway page is silent: sound starts only in the world itself.
  const [entryPreferences] = useState(() => {
    const preferences = applyEntryMode(initialPreferences, entryMode)
    return embedded ? { ...preferences, soundOn: false } : preferences
  })
  const [scene, setScene] = useState<Scene>(entryPreferences.scene)
  const [showClock, setShowClock] = useState(entryPreferences.showClock)
  const [soundOn, setSoundOn] = useState(entryPreferences.soundOn)
  const [volume, setVolume] = useState(entryPreferences.volume)
  const [aliveOn, setAliveOn] = useState(entryPreferences.aliveOn)
  const aliveRuntimeOn = aliveOn && testMode === null
  const [layers, setLayers] = useState<LayerState>(entryPreferences.layers)
  // Events belong to the world, not to Alive mode. Pure Black is the sole
  // opt-out; a black base with Moon/Storm/Fireflies is still a composed world.
  const manualBlack = !aliveOn && scene === 'black' && !layers.moon && !layers.storm && !layers.fireflies
  const worldEventsActive = testMode === null && !manualBlack
  const showerNote = useShowerNote(worldEventsActive && !recording && !embedded)
  const lanternNotes = useLanternNotes(sharedSkyOn && worldEventsActive)
  const [showUtilities, setShowUtilities] = useState(false)
  // The sky picker opens from the sky chip on the dock.
  const [skyOpen, setSkyOpen] = useState(false)
  const [sunrisePanelOpen, setSunrisePanelOpen] = useState(entryMode === 'sunrise')
  const [sleepTimerPanelOpen, setSleepTimerPanelOpen] = useState(entryMode === 'sleep-timer')
  const [snoozeConfirmationVisible, setSnoozeConfirmationVisible] = useState(false)
  const [fullscreenOn, setFullscreenOn] = useState(false)
  const [sleepTimerEndAt, setSleepTimerEndAt] = useState<number | null>(null)
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null)
  const [sleepTimerRemaining, setSleepTimerRemaining] = useState(0)
  const [goodNight, setGoodNight] = useState(false)
  const [keepAwakeAllowed, setKeepAwakeAllowed] = useState(() => {
    try {
      return window.localStorage.getItem(KEEP_AWAKE_STORAGE_KEY) !== '0'
    } catch {
      return true
    }
  })
  // Turned on by hand: holds even with the sound off.
  const [keepAwakeAsked, setKeepAwakeAsked] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const [alarmWakeLockRequested, setAlarmWakeLockRequested] = useState(false)
  const [wakeLockSupported] = useState(() => typeof navigator !== 'undefined' && 'wakeLock' in navigator)
  const [firstVisit, setFirstVisit] = useState(() => {
    if (testMode || recording || embedded) return false
    if (typeof window === 'undefined') return false
    try {
      return window.localStorage.getItem(FIRST_VISIT_STORAGE_KEY) !== '1'
    } catch {
      return true
    }
  })
  const [testEventId, setTestEventId] = useState(51_100)
  const [completedLanternOwlId, setTestLanternOwlId] = useState<number | null>(null)
  const [testSnowActive, setTestSnowActive] = useState(testMode === 'snow-fade' || testMode === 'snow-drifts')
  const [snowFoxTest] = useState(() => testMode === 'snow-drifts' && new URLSearchParams(window.location.search).get('fox') === '1')
  const elementsScene = useElementsTest(testMode === 'elements')
  const weatherTest = useWeatherTest(testMode === 'weather', setTestThawSpeed)
  useEffect(() => {
    if (testMode !== 'weather') return
    // Lets a review script read the ground (snow, water, ice, fire, char).
    ;(window as Window & { __tqwWorld?: unknown }).__tqwWorld = pitchWorld
    return () => { snowTest.thawSpeed = 1 }
  }, [testMode])
  useRevealTest(testMode === 'reveal')
  useHorizonTest(testMode === 'horizon')
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null)
  const wakeLockPendingRef = useRef<Promise<boolean> | null>(null)
  const wakeLockOwnersRef = useRef(new Set<'awake' | 'alarm'>())
  const entryWorldClaimedRef = useRef(!isWeatherEntry(entryMode))
  const entryClockClaimedRef = useRef(entryMode !== 'clock')
  const lastWorldTapRef = useRef<{ at: number; x: number; y: number } | null>(null)
  const controlsVisible = useIdleControls(4200)
  const {
    phase: alivePhase,
    eventPhase,
    weatherSpeed,
    fireflyMultiplier,
    eventFireflies,
    moonHalo,
    skyEvent,
    dryStrike: aliveDryStrike,
    aliveLayers,
    rareEvents: aliveRareEvents,
    completeRareEvent: completeAliveRareEvent,
    ambientLifeEvents,
    showerMeteors,
    completeAmbientLifeEvent,
    replay: replayWorldEvent,
    greet: greetVisitor,
  } = useAliveWorld({
    enabled: testMode === null,
    autonomous: aliveRuntimeOn,
    eventsEnabled: worldEventsActive,
    scene,
    manualStormActive: layers.storm,
    manualMoonVisible: layers.moon,
    setScene,
  })

  useEffect(() => {
    // The inline boot watchdog is intentionally independent of the React/Vite
    // bundle so unsupported embedded browsers never fail as a featureless
    // black rectangle. Reaching this effect means the real app mounted.
    document.documentElement.setAttribute('data-tqw-booted', '1')
    const fallback = document.getElementById('tqw-boot-fallback')
    if (fallback) fallback.style.display = 'none'
  }, [])

  useEffect(() => {
    if (!entryMode) return
    // Discovery-page entry intents are one-shot session instructions, not share
    // URLs or new saved defaults. Remove the marker after hydration so a reload
    // returns to the user's real preferences rather than reapplying the entry.
    const url = new URL(window.location.href)
    url.searchParams.delete('entry')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [entryMode])

  // ?test=snow-drifts: mature drifts under the moon, 45 s of snowfall, then a
  // thaw at 30x so the banks settle away within the minute after.
  // &drifts=deep (any test): start with deep drifts, e.g. for lantern footprints.
  useEffect(() => {
    const deep = new URLSearchParams(window.location.search).get('drifts') === 'deep'
    if (testMode !== 'snow-drifts' && !deep) return
    if (testMode === 'snow-drifts') snowTest.thawSpeed = 30
    let stopTimer = 0
    const beginCycle = () => {
      buildMatureDrifts(window.innerHeight)
      if (testMode !== 'snow-drifts') return
      setTestSnowActive(true)
      worldClock.clearTimeout(stopTimer)
      stopTimer = worldClock.setTimeout(() => setTestSnowActive(false), 45_000)
    }
    const firstTimer = worldClock.setTimeout(beginCycle, 400)
    const cycleTimer = testMode === 'snow-drifts' ? worldClock.setInterval(beginCycle, 130_000) : 0
    return () => {
      snowTest.thawSpeed = 1
      worldClock.clearTimeout(firstTimer)
      worldClock.clearTimeout(stopTimer)
      if (cycleTimer) worldClock.clearInterval(cycleTimer)
    }
  }, [testMode])

  useEffect(() => {
    if (testMode !== 'snow-fade') return
    let stopTimer = 0
    const beginCycle = () => {
      setTestSnowActive(true)
      worldClock.clearTimeout(stopTimer)
      stopTimer = worldClock.setTimeout(() => setTestSnowActive(false), 14_000)
    }
    beginCycle()
    const cycleTimer = worldClock.setInterval(beginCycle, 110_000)
    return () => {
      worldClock.clearTimeout(stopTimer)
      worldClock.clearInterval(cycleTimer)
    }
  }, [testMode])

  useEffect(() => {
    if (testMode !== 'fog' && testMode !== 'moon-veil' && testMode !== 'owl' && testMode !== 'owl-army' && testMode !== 'owl-ufo' && testMode !== 'aurora' && testMode !== 'supernova' && testMode !== 'train' && testMode !== 'lantern' && testMode !== 'meteor' && testMode !== 'meteor-shower' && testMode !== 'great-meteor' && testMode !== 'fireballs' && testMode !== 'owl-eyes' && testMode !== 'impossible-star' && testMode !== 'distant-storm' && testMode !== 'sleigh' && testMode !== 'fireworks') return
    const interval = testMode === 'fog'
      ? 90_000
      : testMode === 'sleigh'
        ? 27_000
      : testMode === 'fireworks'
        ? 88_000
      : testMode === 'owl-ufo'
        ? 26_000
      : testMode === 'impossible-star'
        ? 40_000
      : testMode === 'distant-storm'
        ? 80_000
      : testMode === 'owl' || testMode === 'owl-army'
        ? 18_000
        : testMode === 'owl-eyes'
          ? 14_000
        : testMode === 'aurora'
          ? 100_000
          : testMode === 'supernova' || testMode === 'great-meteor'
            ? 14_000
          : testMode === 'fireballs'
            ? 5_000
          : testMode === 'meteor' || testMode === 'meteor-shower'
            ? 11_000
          : testMode === 'train'
            ? 94_000
            : testMode === 'lantern'
              ? 138_000
              : 30_000
    const timer = worldClock.setInterval(() => setTestEventId((id) => id + 1), interval)
    return () => worldClock.clearInterval(timer)
  }, [testMode])


  useEffect(() => {
    if (testMode !== 'lantern' || lanternTest.reaction !== 'owl') return
    const timer = worldClock.setTimeout(() => setTestLanternOwlId(testEventId + 90_000), 31_000)
    return () => worldClock.clearTimeout(timer)
  }, [lanternTest.reaction, testEventId, testMode])

  // ?test=owl-eyes: the owl every 14 s, with something new to look at each
  // time: a fire balloon rising past the oak, a fireball, a lightning flash
  // beyond the hills, or nothing (its own small owl thing).
  const [owlEyesFixedStim] = useState(readOwlEyesStim)
  const owlEyesStim: OwlEyesStim | null = testMode === 'owl-eyes'
    ? owlEyesFixedStim ?? OWL_EYES_STIMS[testEventId % OWL_EYES_STIMS.length]
    : null
  const [owlEyesMeteorId, setOwlEyesMeteorId] = useState(0)
  const [owlEyesFlashId, setOwlEyesFlashId] = useState(0)
  useEffect(() => {
    if (owlEyesStim === null) return
    if (owlEyesStim === 'balloon') {
      const perch = owlPerch(window.innerWidth, window.innerHeight)
      sendUpBalloon('near', 'sent', -34_000, Math.min(0.9, perch.x / window.innerWidth + 0.1))
      return
    }
    if (owlEyesStim === 'idle') return
    const timer = worldClock.setTimeout(() => {
      if (owlEyesStim === 'meteor') setOwlEyesMeteorId(testEventId)
      else setOwlEyesFlashId(testEventId)
    }, owlEyesStim === 'meteor' ? 3_400 : 2_200)
    return () => worldClock.clearTimeout(timer)
  }, [owlEyesStim, testEventId])

  const testLanternOwlId = completedLanternOwlId === testEventId + 90_000 && lanternTest.reaction === 'owl'
    ? completedLanternOwlId : null

  // "Tap for sound": Sound is on, but the browser holds audio until the first
  // tap or key press. The hint fades on that first touch.
  const [awaitingSoundTap, setAwaitingSoundTap] = useState(() => testMode === null && !recording && !embedded && entryPreferences.soundOn)
  useEffect(() => {
    if (!awaitingSoundTap) return
    const heard = () => setAwaitingSoundTap(false)
    const events = ['pointerdown', 'touchstart', 'keydown'] as const
    events.forEach((event) => document.addEventListener(event, heard, { capture: true, passive: true }))
    window.addEventListener(PITCH_AUDIO_READY_EVENT, heard)
    return () => {
      events.forEach((event) => document.removeEventListener(event, heard, true))
      window.removeEventListener(PITCH_AUDIO_READY_EVENT, heard)
    }
  }, [awaitingSoundTap])
  const soundHintVisible = awaitingSoundTap && soundOn
  // A phone that locks itself silences the world. So the screen stays on while
  // there is sound, and is let go when the sound ends (the sleep timer, mute).
  const keepAwake = wakeLockSupported && testMode === null && !recording && !embedded
    && keepAwakeAllowed && (keepAwakeAsked || (soundOn && !awaitingSoundTap))

  useGreeting(testMode === null && !recording && !embedded && worldEventsActive, firstVisit, greetVisitor)

  const dismissFirstVisit = useCallback(() => {
    setFirstVisit(false)
    try {
      window.localStorage.setItem(FIRST_VISIT_STORAGE_KEY, '1')
    } catch {
      // The intro can safely reappear when storage is unavailable.
    }
  }, [])

  useEffect(() => {
    if (!firstVisit) return
    const dismiss = () => dismissFirstVisit()
    window.addEventListener('pointerdown', dismiss, { once: true, passive: true })
    window.addEventListener('mousedown', dismiss, { once: true, passive: true })
    window.addEventListener('click', dismiss, { once: true, passive: true })
    window.addEventListener('touchstart', dismiss, { once: true, passive: true })
    window.addEventListener('keydown', dismiss, { once: true })
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('mousedown', dismiss)
      window.removeEventListener('click', dismiss)
      window.removeEventListener('touchstart', dismiss)
      window.removeEventListener('keydown', dismiss)
    }
  }, [dismissFirstVisit, firstVisit])

  const wakeFromGoodNight = useCallback(() => setGoodNight(false), [])

  useEffect(() => {
    if (!skyOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSkyOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [skyOpen])

  useEffect(() => {
    if (!showUtilities) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowUtilities(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [showUtilities])

  useEffect(() => {
    const id = worldClock.setInterval(saveWorld, 15000)
    const persist = () => saveWorld()
    const persistWhenHidden = () => {
      if (document.visibilityState === 'hidden') saveWorld()
    }

    window.addEventListener('pagehide', persist)
    document.addEventListener('visibilitychange', persistWhenHidden)
    return () => {
      worldClock.clearInterval(id)
      window.removeEventListener('pagehide', persist)
      document.removeEventListener('visibilitychange', persistWhenHidden)
      saveWorld()
    }
  }, [])

  const chooseScene = (nextScene: Scene) => {
    entryWorldClaimedRef.current = true
    // Choosing a world is also the explicit "take control" gesture when Alive
    // is running. Manual composition starts clean rather than inheriting hidden
    // overlay choices from before Alive was enabled. Every sky starts under the
    // moon; Moon in the picker turns it off.
    if (aliveOn) setLayers({ moon: true, storm: false, fireflies: false })
    else setLayers((value) => ({ ...value, moon: true }))
    setAliveOn(false)
    // This runs synchronously inside the user's click, satisfying browser audio policy
    // before any later animation frame needs meteor/thunder/fire audio.
    if (soundOn) unlockPitchAudio()
    setScene(nextScene)
  }

  const chooseBlackout = () => {
    entryWorldClaimedRef.current = true
    entryClockClaimedRef.current = true
    setAliveOn(false)
    if (soundOn) unlockPitchAudio()
    setScene('black')
    setShowClock(false)
    setLayers({ moon: false, storm: false, fireflies: false })
  }

  const toggleSound = () => {
    if (!soundOn) unlockPitchAudio()
    setSoundOn((value) => {
      const next = !value
      if (next) {
        const remaining = sleepTimerEndAt === null ? null : sleepTimerEndAt - worldClock.wallNow()
        if (remaining !== null && remaining > 0 && remaining <= SLEEP_FADE_MS) {
          fadePitchAudioToSilence(remaining / 1000)
        } else {
          restorePitchAudioFade()
        }
      }
      return next
    })
  }

  const toggleLayer = (layer: LayerKey) => {
    entryWorldClaimedRef.current = true
    if (layer === 'storm' && soundOn) unlockPitchAudio()

    if (aliveOn) {
      // Alive is a complete autonomous state. Touching any manual atmosphere
      // control means "I'll take it from here" and exits Alive immediately.
      setAliveOn(false)
      if (scene === 'calm') setScene('black')
      setLayers({
        moon: true,
        storm: layer === 'storm',
        fireflies: layer === 'fireflies',
      })
      return
    }

    setLayers((value) => ({ ...value, [layer]: !value[layer] }))
  }

  useEffect(() => {
    setPitchAudioMuted(!soundOn)
    if (!soundOn) suspendPitchAudio()
  }, [soundOn])

  useEffect(() => {
    setPitchAudioVolume(volume)
  }, [volume])

  useEffect(() => {
    if (!soundOn || document.visibilityState !== 'visible') return
    const audioCtx = unlockPitchAudio()
    if (!audioCtx) return

    const controller = typeof AbortController === 'undefined' ? undefined : new AbortController()
    void warmPitchAudioBank(controller?.signal)
    return () => controller?.abort()
  }, [soundOn])

  useEffect(() => {
    // A hidden/backgrounded page should never keep sounding. Resume is attempted
    // when the page becomes visible again, while the gesture listeners remain as
    // a browser-policy fallback for mobile browsers that demand a fresh gesture.
    const prepareEnabledAudio = () => {
      if (!soundOn || document.visibilityState !== 'visible') return
      unlockPitchAudio()
    }

    const syncAudioVisibility = () => {
      if (document.visibilityState !== 'visible') {
        suspendPitchAudio()
        return
      }
      prepareEnabledAudio()
    }

    const suspendForPageHide = () => suspendPitchAudio()
    const unlockOnGesture = () => prepareEnabledAudio()

    document.addEventListener('visibilitychange', syncAudioVisibility)
    window.addEventListener('pagehide', suspendForPageHide)
    window.addEventListener('pageshow', syncAudioVisibility)

    // Capture phase makes the audio unlock happen before whichever control/world
    // interaction the user actually intended. Sound persisted ON therefore needs
    // one ordinary browser gesture after a fresh load, never a mute/unmute cycle.
    document.addEventListener('pointerdown', unlockOnGesture, { capture: true, passive: true })
    document.addEventListener('mousedown', unlockOnGesture, { capture: true, passive: true })
    document.addEventListener('click', unlockOnGesture, { capture: true, passive: true })
    document.addEventListener('touchstart', unlockOnGesture, { capture: true, passive: true })
    document.addEventListener('touchend', unlockOnGesture, { capture: true, passive: true })
    document.addEventListener('keydown', unlockOnGesture, true)

    syncAudioVisibility()

    return () => {
      document.removeEventListener('visibilitychange', syncAudioVisibility)
      window.removeEventListener('pagehide', suspendForPageHide)
      window.removeEventListener('pageshow', syncAudioVisibility)
      document.removeEventListener('pointerdown', unlockOnGesture, true)
      document.removeEventListener('mousedown', unlockOnGesture, true)
      document.removeEventListener('click', unlockOnGesture, true)
      document.removeEventListener('touchstart', unlockOnGesture, true)
      document.removeEventListener('touchend', unlockOnGesture, true)
      document.removeEventListener('keydown', unlockOnGesture, true)
    }
  }, [soundOn])

  useEffect(() => {
    // A doorway page's live window never rewrites the visitor's own setup.
    if (embedded) return
    try {
      const currentPreferences: PitchPreferences = { scene, showClock, soundOn, volume, aliveOn, layers }
      // Static discovery entries are ephemeral. Until the user deliberately
      // touches the related control, keep those fields at their saved values so
      // opening /rain/ or /?entry=clock cannot silently rewrite a setup.
      const nextPreferences = preferencesForEntryPersistence(
        currentPreferences,
        initialPreferences,
        entryMode,
        entryWorldClaimedRef.current,
        entryClockClaimedRef.current,
      )
      window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(nextPreferences))
    } catch {
      // Preferences are optional in private/restricted browser contexts.
    }
  }, [scene, showClock, soundOn, volume, aliveOn, layers, initialPreferences, entryMode])

  const cancelSleepTimer = useCallback(() => {
    setSleepTimerEndAt(null)
    setSleepTimerMinutes(null)
    setSleepTimerRemaining(0)
    restorePitchAudioFade()
  }, [])

  const setSleepTimer = (minutes: number) => {
    if (soundOn) unlockPitchAudio()
    restorePitchAudioFade()
    const duration = minutes * 60_000
    setSleepTimerEndAt(worldClock.wallNow() + duration)
    setSleepTimerMinutes(minutes)
    setSleepTimerRemaining(duration)
  }

  useEffect(() => {
    if (sleepTimerEndAt === null) return

    const finishAt = sleepTimerEndAt
    let fadeTimeout = 0
    let finishTimeout = 0
    let remainingInterval = 0

    const finishTimer = () => {
      setPitchAudioMuted(true)
      setSoundOn(false)
      setSleepTimerEndAt(null)
      setSleepTimerMinutes(null)
      setSleepTimerRemaining(0)
    }

    const schedule = () => {
      const remaining = finishAt - worldClock.wallNow()
      setSleepTimerRemaining(Math.max(0, remaining))

      if (remaining <= 0) {
        finishTimer()
        return
      }

      if (remaining <= SLEEP_FADE_MS) {
        fadePitchAudioToSilence(remaining / 1000)
      } else {
        fadeTimeout = worldClock.setTimeout(() => {
          const fadeRemaining = Math.max(0.05, (finishAt - worldClock.wallNow()) / 1000)
          fadePitchAudioToSilence(Math.min(SLEEP_FADE_MS / 1000, fadeRemaining))
        }, remaining - SLEEP_FADE_MS)
      }

      finishTimeout = worldClock.setTimeout(finishTimer, remaining)
      remainingInterval = worldClock.setInterval(() => {
        const nextRemaining = finishAt - worldClock.wallNow()
        setSleepTimerRemaining(Math.max(0, nextRemaining))
      }, 15_000)
    }

    schedule()

    return () => {
      worldClock.clearTimeout(fadeTimeout)
      worldClock.clearTimeout(finishTimeout)
      worldClock.clearInterval(remainingInterval)
    }
  }, [sleepTimerEndAt])

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current
    wakeLockRef.current = null
    setWakeLockActive(false)
    if (!sentinel) return
    try {
      await sentinel.release()
    } catch {
      // Releasing an already-released wake lock is harmless.
    }
  }, [])

  const acquireWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      setWakeLockActive(true)
      return true
    }
    if (!wakeLockSupported || document.visibilityState !== 'visible') return false
    const wakeLock = (navigator as WakeLockNavigator).wakeLock
    if (!wakeLock) return false

    // One request at a time, or a quick second tap would leave a lock behind.
    if (wakeLockPendingRef.current) return wakeLockPendingRef.current
    const request = (async () => {
      const sentinel = await wakeLock.request('screen')
      if (wakeLockOwnersRef.current.size === 0) {
        // Nobody wants it any more: let go before it is ever used.
        await sentinel.release()
        return false
      }
      wakeLockRef.current = sentinel
      setWakeLockActive(true)
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null
          setWakeLockActive(false)
        }
      })
      return true
    })().catch(() => false)
    wakeLockPendingRef.current = request
    void request.finally(() => { wakeLockPendingRef.current = null })
    return request
  }, [wakeLockSupported])

  const toggleKeepAwake = () => {
    const next = !keepAwake
    setKeepAwakeAllowed(next)
    setKeepAwakeAsked(next)
    try {
      window.localStorage.setItem(KEEP_AWAKE_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // Still applies to this visit when storage is unavailable.
    }
  }

  useEffect(() => {
    if (!keepAwake) return
    const owners = wakeLockOwnersRef.current
    owners.add('awake')
    void Promise.resolve().then(acquireWakeLock)
    // Some browsers only agree during a finished tap, so ask again on the next one.
    const retry = () => { if (!wakeLockRef.current) void acquireWakeLock() }
    document.addEventListener('click', retry, { capture: true, passive: true })
    return () => {
      document.removeEventListener('click', retry, true)
      owners.delete('awake')
      if (owners.size === 0) void releaseWakeLock()
    }
  }, [keepAwake, acquireWakeLock, releaseWakeLock])

  const requestAlarmWakeLock = useCallback(async () => {
    setAlarmWakeLockRequested(true)
    wakeLockOwnersRef.current.add('alarm')
    return acquireWakeLock()
  }, [acquireWakeLock])

  const releaseAlarmWakeLock = useCallback(async () => {
    setAlarmWakeLockRequested(false)
    wakeLockOwnersRef.current.delete('alarm')
    if (wakeLockOwnersRef.current.size === 0) await releaseWakeLock()
  }, [releaseWakeLock])

  useEffect(() => {
    const reacquireWhenVisible = () => {
      if (document.visibilityState === 'visible' && wakeLockOwnersRef.current.size > 0 && !wakeLockRef.current) {
        void acquireWakeLock()
      }
    }

    document.addEventListener('visibilitychange', reacquireWhenVisible)
    return () => document.removeEventListener('visibilitychange', reacquireWhenVisible)
  }, [acquireWakeLock])

  useEffect(() => () => {
    wakeLockOwnersRef.current.clear()
    void releaseWakeLock()
  }, [releaseWakeLock])

  const sunrise = useSunriseAlarm({
    initialSetupOpen: entryMode === 'sunrise',
    wakeLockSupported,
    alarmWakeLockReady: alarmWakeLockRequested && wakeLockActive,
    requestAlarmWakeLock,
    releaseAlarmWakeLock,
    setNightAudioMix: setPitchAudioDawnMix,
  })

  const setSunriseSetupOpen = sunrise.setSetupOpen
  useEffect(() => {
    setSunriseSetupOpen(sunrisePanelOpen)
  }, [sunrisePanelOpen, setSunriseSetupOpen])

  const morningCard = useMorningCard({ enabled: testMode === null && !firstVisit && !recording && !embedded, sunriseLifecycle: sunrise.runtime.lifecycle })

  // Adjust transient UI with the lifecycle before children render the new phase.
  const [previousSunriseLifecycle, setPreviousSunriseLifecycle] = useState(sunrise.runtime.lifecycle)
  if (previousSunriseLifecycle !== sunrise.runtime.lifecycle) {
    setPreviousSunriseLifecycle(sunrise.runtime.lifecycle)
    setSnoozeConfirmationVisible(sunrise.runtime.lifecycle === 'snoozed')
    if (sunrise.runtime.lifecycle === 'holding') {
      setShowUtilities(false)
      setSunrisePanelOpen(false)
    }
  }
  useEffect(() => {
    if (sunrise.runtime.lifecycle !== 'snoozed') return
    const timeout = worldClock.setTimeout(() => setSnoozeConfirmationVisible(false), 1800)
    return () => worldClock.clearTimeout(timeout)
  }, [sunrise.runtime.lifecycle])


  const toggleAlive = () => {
    entryWorldClaimedRef.current = true
    if (soundOn) unlockPitchAudio()

    if (aliveOn) {
      setAliveOn(false)
      if (scene === 'calm') setScene('black')
    } else {
      // Alive owns the complete world. Clear manual atmosphere choices so there
      // is never a hidden additive state waiting underneath it.
      setLayers({ moon: false, storm: false, fireflies: false })
      // Alive resumes its own persisted wall-clock timeline. The hook restores
      // whichever phase should be happening now, so do not force a fresh calm
      // world here.
      setAliveOn(true)
    }

    setShowUtilities(false)
    setSkyOpen(false)
  }

  useEffect(() => {
    const syncFullscreenState = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null }
      setFullscreenOn(Boolean(document.fullscreenElement ?? doc.webkitFullscreenElement))
    }

    document.addEventListener('fullscreenchange', syncFullscreenState)
    document.addEventListener('webkitfullscreenchange', syncFullscreenState as EventListener)
    syncFullscreenState()
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState)
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState as EventListener)
    }
  }, [])

  const goFullscreen = async () => {
    if (soundOn) unlockPitchAudio()
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null
        webkitExitFullscreen?: () => Promise<void> | void
      }
      const root = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void
      }
      const fullscreenElement = document.fullscreenElement ?? doc.webkitFullscreenElement

      if (!fullscreenElement) {
        if (typeof root.requestFullscreen === 'function') await root.requestFullscreen()
        else if (typeof root.webkitRequestFullscreen === 'function') await root.webkitRequestFullscreen()
      } else if (typeof document.exitFullscreen === 'function') {
        await document.exitFullscreen()
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen()
      }
    } catch {
      // Fullscreen support varies by browser; failure is harmless.
    }
  }

  const isWorldSurfaceTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return true
    return !target.closest('button, input, label, .control-dock, .utility-panel, dialog, .sunrise-wake-actions')
  }

  const HOLD_SHOW_MS = 180
  const HOLD_RELEASE_MS = 1_000

  const cancelHold = () => {
    const hold = holdRef.current
    if (!hold) return
    realClock.clearTimeout(hold.showTimer)
    realClock.clearTimeout(hold.releaseTimer)
    holdRef.current = null
    if (!hold.released) setHoldGlow((glow) => (glow?.id === hold.id ? null : glow))
  }

  const releaseHold = () => {
    const hold = holdRef.current
    if (!hold) return
    hold.released = true
    // A long press is not half of a double tap.
    lastWorldTapRef.current = null
    const { id, x, y } = hold
    if (canSendLantern()) {
      void sendLantern(x / Math.max(1, window.innerWidth), y / Math.max(1, window.innerHeight))
      setLanternSentAt(worldClock.wallNow())
      setHoldGlow({ id, x, y, phase: 'released' })
      realClock.setTimeout(() => setHoldGlow((glow) => (glow?.id === id ? null : glow)), 1_400)
    } else {
      setHoldGlow({ id, x, y, phase: 'fizzle' })
      lanternNotes.show('your lantern is still rising')
      realClock.setTimeout(() => setHoldGlow((glow) => (glow?.id === id ? null : glow)), 600)
    }
  }

  const startHold = (x: number, y: number) => {
    cancelHold()
    const id = ++holdIdRef.current
    holdRef.current = {
      id,
      x,
      y,
      released: false,
      showTimer: realClock.setTimeout(() => setHoldGlow({ id, x, y, phase: 'gathering' }), HOLD_SHOW_MS),
      releaseTimer: realClock.setTimeout(releaseHold, HOLD_RELEASE_MS),
    }
  }

  const handleWorldPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (isWorldSurfaceTarget(event.target)) {
      setShowUtilities(false)
      setSkyOpen(false)
      if (holdAllowedRef.current && event.isPrimary && (event.pointerType !== 'mouse' || event.button === 0)) {
        startHold(event.clientX, event.clientY)
      }
    }
  }

  const handleWorldPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const hold = holdRef.current
    if (!hold || hold.released) return
    if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 14) cancelHold()
  }

  const handleWorldPointerCancel = () => {
    if (holdRef.current && !holdRef.current.released) cancelHold()
  }

  const handleWorldContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    // Holding the sky on a phone would otherwise open the browser's menu.
    if (holdAllowedRef.current && isWorldSurfaceTarget(event.target)) event.preventDefault()
  }

  const handleWorldDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!isWorldSurfaceTarget(event.target)) return
    void goFullscreen()
  }

  const handleWorldPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const hold = holdRef.current
    if (hold) {
      if (hold.released) {
        holdRef.current = null
        return
      }
      cancelHold()
    }
    if (event.pointerType === 'mouse' || !isWorldSurfaceTarget(event.target)) return

    const now = realClock.now()
    const previous = lastWorldTapRef.current
    lastWorldTapRef.current = { at: now, x: event.clientX, y: event.clientY }
    if (!previous) return

    const closeInTime = now - previous.at <= 360
    const closeInSpace = Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 32
    if (!closeInTime || !closeInSpace) return

    lastWorldTapRef.current = null
    void goFullscreen()
  }

  const normalDisplayLayers: LayerState = aliveRuntimeOn
    ? aliveLayers
    : layers
  const displayLayers: LayerState = testMode === 'fog'
    ? { moon: true, storm: false, fireflies: false }
    : testMode === 'weather'
      ? { moon: true, storm: weatherTest.storm, fireflies: false }
    : testMode === 'storm'
      ? { moon: true, storm: true, fireflies: false }
    : testMode === 'moon-veil' || testMode === 'snow-drifts' || testMode === 'land' || testMode === 'elements' || testMode === 'reveal' || testMode === 'horizon' || testMode === 'cabin' || testMode === 'balloons'
      ? { moon: true, storm: false, fireflies: false }
    : testMode === 'train' || testMode === 'lantern'
      ? { moon: true, storm: testMode === 'lantern' && (lanternTest.reaction === 'lightning' || lanternTest.reaction === 'strike'), fireflies: false }
    : testMode === 'lotus'
      ? { moon: true, storm: true, fireflies: false }
    : testMode === 'bubbles'
      ? { moon: true, storm: false, fireflies: true }
    : testMode === 'owl' || testMode === 'owl-ufo' || testMode === 'aurora' || testMode === 'night' || testMode === 'rain' || testMode === 'heavy-rain' || testMode === 'meteor' || testMode === 'meteor-shower' || testMode === 'great-meteor' || testMode === 'fireballs' || testMode === 'owl-eyes' || testMode === 'impossible-star' || testMode === 'distant-storm' || testMode === 'sleigh' || testMode === 'fireworks'
      ? { moon: false, storm: false, fireflies: false }
      : normalDisplayLayers
  const displayScene: Scene = testMode === 'elements'
    ? elementsScene
    : testMode === 'weather'
      ? weatherTest.scene
    : testMode === 'rain' || testMode === 'heavy-rain' || testMode === 'lotus' || testMode === 'storm'
    ? 'rain'
    : testMode === 'snow-fade' || testMode === 'snow-drifts'
      ? (testSnowActive ? 'snow' : 'calm')
      : testMode === 'lantern'
        ? (lanternTest.weather ?? (lanternTest.reaction === 'lightning' || lanternTest.reaction === 'strike' ? 'rain' : 'calm'))
        : testMode === 'fog' || testMode === 'owl' || testMode === 'owl-army' || testMode === 'owl-ufo' || testMode === 'aurora' || testMode === 'supernova' || testMode === 'train' || testMode === 'night' || testMode === 'meteor' || testMode === 'meteor-shower' || testMode === 'land' || testMode === 'reveal' || testMode === 'horizon' || testMode === 'cabin' || testMode === 'balloons' || testMode === 'great-meteor' || testMode === 'fireballs' || testMode === 'bubbles' || testMode === 'owl-eyes' || testMode === 'impossible-star' || testMode === 'distant-storm' || testMode === 'sleigh' || testMode === 'fireworks'
          ? 'calm'
          : scene
  const testFogEvent: RareEventState | null = testMode === 'fog'
    ? { kind: 'ground-fog', id: testEventId }
    : null
  const testOwlEvent: RareEventState | null = testMode === 'owl' || testMode === 'owl-army' || testMode === 'owl-ufo' || testMode === 'owl-eyes'
    ? { kind: testMode === 'owl-ufo' ? 'owl-ufo' : testMode === 'owl-army' ? 'owl-army' : 'owl', id: testEventId }
    : testMode === 'lantern' && testLanternOwlId !== null
      ? { kind: 'owl', id: testLanternOwlId }
      : null
  const testAuroraEvent: RareEventState | null = testMode === 'aurora'
    ? { kind: 'aurora', id: testEventId }
    : null
  const testSupernovaEvent: RareEventState | null = testMode === 'supernova'
    ? { kind: 'supernova', id: testEventId }
    : testMode === 'great-meteor'
      ? { kind: 'great-meteor', id: testEventId }
    : testMode === 'impossible-star' || testMode === 'distant-storm' || testMode === 'sleigh' || testMode === 'fireworks'
      ? { kind: testMode, id: testEventId }
      : null
  // ?test=fireballs: one shower fireball every few seconds, somewhere new.
  const testFireballs: ShowerMeteorOnScreen[] | null = testMode === 'fireballs'
    ? [{
        id: testEventId,
        shower: 'geminids',
        startX: 14 + ((testEventId * 37) % 60),
        startY: 6 + ((testEventId * 13) % 18),
        travelX: testEventId % 2 === 0 ? 16 : -16,
        travelY: 30,
        duration: 1_900,
        brightness: 0.95,
        fireball: true,
      }]
    : testMode === 'owl-eyes' && owlEyesMeteorId === testEventId
      ? [{
          id: testEventId,
          shower: 'geminids',
          startX: 30 + ((testEventId * 37) % 40),
          startY: 8,
          travelX: testEventId % 2 === 0 ? 18 : -18,
          travelY: 28,
          duration: 2_200,
          brightness: 0.95,
          fireball: true,
        }]
      : null
  const testMoonVeilEvent: AliveSkyEvent | null = testMode === 'moon-veil'
    ? { id: testEventId, kind: 'moon-veil', duration: 26_000 }
    : null
  const testMeteorEvent: AliveSkyEvent | null = testMode === 'meteor'
    ? { id: testEventId, kind: 'shooting-star', startX: 22, startY: 18, travelX: 58, travelY: 78, duration: 3_200, direction: 1 }
    : testMode === 'meteor-shower'
      ? { id: testEventId, kind: 'meteor-shower', direction: 1, count: 7, duration: 8_000 }
      : null
  const testTrainEvent: AmbientLifeEvent | null = testMode === 'train' || (testMode === 'lantern' && lanternTest.reaction === 'train')
    ? {
        id: testEventId,
        kind: 'train',
        duration: 90_000,
        direction: testEventId % 2 === 0 ? -1 : 1,
        startY: 80.0,
        travelY: -3.1,
        startScale: 1.05,
        endScale: 0.76,
        horn: true,
        hornDelay: 12_000,
      }
    : null
  const testLanternEvent: AmbientLifeEvent | null = testMode === 'lantern' && lanternTest.weather !== 'ember'
    ? {
        id: testEventId,
        kind: 'lantern',
        duration: 132_000,
        direction: testEventId % 2 === 0 ? -1 : 1,
        startScale: 0.98,
        endScale: 1.04,
      }
    : null
  const sleepTimerActive = sleepTimerEndAt !== null
  const sleetOn = testMode === 'weather' ? weatherTest.sleet : aliveRuntimeOn && alivePhase === 'sleet'
  const blackoutActive = !aliveRuntimeOn && displayScene === 'black' && !showClock && !displayLayers.moon && !displayLayers.storm && !displayLayers.fireflies
  const moon = useMoon()
  // The sky chip says what the sky is doing: this world's weather, or the scene picked.
  const skyChip: { icon: React.ReactNode; name: string; detail: string | null } = aliveOn
    ? { icon: <Orbit size={17} strokeWidth={1.5} />, name: 'This world', detail: SKY_WORDS[alivePhase] }
    : scene === 'rain'
      ? { icon: <CloudRain size={17} strokeWidth={1.5} />, name: 'Rain', detail: null }
      : scene === 'snow'
        ? { icon: <Snowflake size={17} strokeWidth={1.5} />, name: 'Snow', detail: null }
        : scene === 'ember'
          ? { icon: <Flame size={17} strokeWidth={1.5} />, name: 'Ember', detail: null }
          : { icon: <Circle size={17} strokeWidth={1.5} />, name: blackoutActive ? 'Pure black' : 'Black sky', detail: null }
  // The sunrise alarm outranks Good night: dawn must never come up dimmed.
  const dawnShowing = sunrise.previewActive || ['dawn', 'holding', 'finishing'].includes(sunrise.runtime.lifecycle)
  const asleep = goodNight && !dawnShowing
  useEffect(() => {
    restScene(asleep)
    return () => restScene(false)
  }, [asleep])

  const sayGoodNight = () => {
    // Muted stays muted: someone may be asleep beside them already.
    if (soundOn) unlockPitchAudio()
    setShowUtilities(false)
    setSkyOpen(false)
    // A focused button would hold the bar on screen.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setGoodNight(true)
  }

  const interfaceAwake = asleep ? false : controlsVisible || showUtilities || skyOpen || sunrisePanelOpen || firstVisit
  const holdAllowed = sharedSkyOn && displayScene !== 'black'
  useEffect(() => {
    holdAllowedRef.current = holdAllowed
    if (!holdAllowed) cancelHold()
  })

  return (
    <main
      className={`pitchblack ${interfaceAwake ? 'interface-awake' : 'interface-asleep'}`}
      data-scene={displayScene}
      data-layer-moon={displayLayers.moon ? 'on' : 'off'}
      data-layer-storm={displayLayers.storm ? 'on' : 'off'}
      data-layer-fireflies={displayLayers.fireflies ? 'on' : 'off'}
      data-alive={aliveRuntimeOn ? 'on' : 'off'}
      data-alive-phase={alivePhase}
      style={{ '--dawn-night-opacity': Math.max(0, 1 - sunrise.visualFraction * 2.5) } as import('react').CSSProperties}
      data-sunrise={sunrise.previewActive ? 'preview' : sunrise.runtime.lifecycle}
      onPointerDown={handleWorldPointerDown}
      onDoubleClick={handleWorldDoubleClick}
      onPointerUp={handleWorldPointerUp}
      onPointerMove={handleWorldPointerMove}
      onPointerCancel={handleWorldPointerCancel}
      onContextMenu={handleWorldContextMenu}
    >
      <div className="scene-layer">
        {(aliveRuntimeOn || testMode === 'aurora' || testMode === 'supernova' || testMode === 'train' || testMode === 'lantern' || testMode === 'land' || testMode === 'reveal' || testMode === 'horizon' || testMode === 'cabin' || (testMode === 'elements' && elementsScene === 'calm')) && <AliveNightSky phase={testMode === 'train' || testMode === 'lantern' || testMode === 'land' || testMode === 'reveal' || testMode === 'horizon' || testMode === 'cabin' ? 'calm' : alivePhase} />}
        {worldEventsActive && aliveRareEvents.filter((event) => event.kind !== 'ground-fog' && event.kind !== 'snow-fox' && !isOwlEvent(event.kind)).map((event) => (
          <RareSkyEventLayer
            key={`alive-rare-sky-${event.kind}-${event.id}-${event.replay ?? 0}`}
            event={event}
            soundOn={soundOn}
            onComplete={completeAliveRareEvent}
          />
        ))}
        {testAuroraEvent && (
          <RareSkyEventLayer
            key={`test-aurora-${testAuroraEvent.id}`}
            event={testAuroraEvent}
            soundOn={false}
          />
        )}
        {testSupernovaEvent && (
          <RareSkyEventLayer
            key={`test-supernova-${testSupernovaEvent.id}`}
            event={testSupernovaEvent}
            soundOn={(testSupernovaEvent.kind === 'sleigh' || testSupernovaEvent.kind === 'fireworks') && soundOn}
          />
        )}
        <GlobalMoon visible={displayLayers.moon} halo={worldEventsActive && displayLayers.moon && moonHalo} />
        <NightLandLayer visible={displayScene !== 'black'} moonVisible={displayLayers.moon} scene={displayScene} forceGlimpse={testMode === 'land' || testMode === 'elements'} cabinTest={testMode === 'cabin'} />
        <FireBalloonLayer scene={displayScene} />
        {/* Owls live on the land (the oak, the shore forest), so they draw above it. */}
        {worldEventsActive && aliveRareEvents.filter((event) => isOwlEvent(event.kind)).map((event) => (
          <RareSkyEventLayer
            key={`alive-rare-owl-${event.kind}-${event.id}-${event.replay ?? 0}`}
            event={event}
            soundOn={soundOn}
            onComplete={completeAliveRareEvent}
          />
        ))}
        {testOwlEvent && (
          <RareSkyEventLayer
            key={`test-owl-${testOwlEvent.id}`}
            event={testOwlEvent}
            soundOn={soundOn}
          />
        )}
        {worldEventsActive && ambientLifeEvents.map((event) => (
          <AmbientLifeLayer
            key={`ambient-life-${event.kind}-${event.id}-${event.replay ?? 0}`}
            event={event}
            soundOn={soundOn}
            phase={eventPhase}
            onComplete={completeAmbientLifeEvent}
          />
        ))}
        {testTrainEvent && (
          <AmbientLifeLayer
            key={`test-train-${testTrainEvent.id}`}
            event={testTrainEvent}
            soundOn={soundOn}
            phase="calm"
          />
        )}
        {testLanternEvent && (
          <AmbientLifeLayer
            key={`test-lantern-${testLanternEvent.id}`}
            event={testLanternEvent}
            soundOn={soundOn}
            phase={lanternTest.weather === 'snow' ? 'snow' : lanternTest.reaction === 'lightning' || lanternTest.reaction === 'strike' || lanternTest.weather === 'rain' ? 'rain' : 'calm'}
          />
        )}
        <div className={`world-weather-layer ${displayScene === 'black' ? 'world-hidden' : ''}`}>
          <WorldBaseScene scene={displayScene} />
          <WaterLifeLayer
            scene={displayScene}
            stormActive={displayLayers.storm}
            soundOn={soundOn}
            moonVisible={displayLayers.moon}
            testMode={testMode === 'lotus' || testMode === 'bubbles' ? testMode : null}
          />
          {worldEventsActive && aliveRareEvents.filter((event) => event.kind === 'ground-fog').map((event) => (
            <RareGroundEventLayer
              key={`alive-rare-ground-${event.kind}-${event.id}-${event.replay ?? 0}`}
              event={event}
              onComplete={completeAliveRareEvent}
            />
          ))}
          {testFogEvent && <RareGroundEventLayer key={`test-fog-${testFogEvent.id}`} event={testFogEvent} />}
          {worldEventsActive && aliveRareEvents.filter((event) => event.kind === 'snow-fox').map((event) => (
            <SnowFoxLayer key={`alive-snow-fox-${event.id}`} id={event.id} soundOn={soundOn} onComplete={completeAliveRareEvent} />
          ))}
          {snowFoxTest && <SnowFoxLayer id={2} soundOn={soundOn} repeat />}
          <SnowScene
            active={displayScene === 'snow' || sleetOn}
            sleet={sleetOn}
            alive={testMode === 'snow-fade' ? !testSnowActive : aliveRuntimeOn || testMode === 'weather'}
            soundOn={soundOn}
            speed={testMode === 'snow-fade' ? (testSnowActive ? 0.87 : 1) : aliveRuntimeOn ? weatherSpeed : 1}
          />
          <RainScene
            active={displayScene === 'rain'}
            sleet={sleetOn}
            alive={aliveRuntimeOn || testMode === 'weather'}
            soundOn={soundOn}
            speed={aliveRuntimeOn ? weatherSpeed : 1}
            audioTest={testMode === 'rain' ? 'steady' : testMode === 'heavy-rain' ? 'heavy' : undefined}
          />
          <EmberScene
            active={displayScene === 'ember'}
            rainActive={displayScene === 'rain'}
            snowActive={displayScene === 'snow' || sleetOn}
            speed={1}
            soundOn={soundOn}
            visible={displayScene !== 'black'}
            externalMeteorId={worldEventsActive && skyEvent?.kind === 'meteor-impact' ? skyEvent.id : 0}
          />
        </div>
        <FirefliesLayer
          active={displayLayers.fireflies || (worldEventsActive && eventFireflies)}
          visible
          abundance={worldEventsActive && eventFireflies ? fireflyMultiplier : 1}
        />
        <AliveSkyEvents event={testMeteorEvent ?? testMoonVeilEvent ?? (worldEventsActive ? skyEvent : null)} />
        <ShowerMeteors meteors={testFireballs ?? (worldEventsActive ? showerMeteors : [])} />
        <StormLayer
          active={displayLayers.storm}
          scene={displayScene}
          soundOn={soundOn}
          groundStrikeChance={testMode === 'lantern' && (lanternTest.reaction === 'lightning' || lanternTest.reaction === 'strike') ? 0 : testMode === 'weather' ? 0.22 : aliveRuntimeOn ? (displayScene === 'snow' ? 0.08 : 0.14) : 0.42}
          forceFirstGroundStrikeAfterMs={testMode === 'lantern' && lanternTest.reaction === 'strike' ? 40_000 : testMode === 'lantern' && lanternTest.reaction === 'lightning' ? 22_000 : undefined}
          depthRevealEventId={owlEyesStim === 'flash' && owlEyesFlashId === testEventId ? testEventId : worldEventsActive && skyEvent?.kind === 'depth-flash' ? skyEvent.id : 0}
          dryStrike={testMode === 'weather' ? weatherTest.strike : worldEventsActive ? aliveDryStrike : null}
        />
        <AliveAmbience
          active={aliveRuntimeOn || testMode === 'train' || testMode === 'owl' || testMode === 'night' || testMode === 'rain' || testMode === 'heavy-rain'}
          soundOn={soundOn}
          phase={testMode === 'train' || testMode === 'owl' || testMode === 'night' ? 'calm' : testMode === 'rain' || testMode === 'heavy-rain' ? 'rain' : alivePhase}
        />
        <ChristmasBells soundOn={soundOn} />
        <SunriseLayer
          level={sunrise.visualLevel}
          progress={sunrise.visualFraction}
          lifecycle={sunrise.previewActive ? 'preview' : sunrise.runtime.lifecycle}
        />
      </div>


      {showClock && <ClockDisplay awake={controlsVisible} />}
      <SunriseDialog open={sunrisePanelOpen} onClose={() => setSunrisePanelOpen(false)} sunrise={sunrise} sleepTimerActive={sleepTimerActive} />
      <SleepTimerDialog
        open={sleepTimerPanelOpen}
        onClose={() => setSleepTimerPanelOpen(false)}
        active={sleepTimerActive}
        endAt={sleepTimerEndAt}
        selectedMinutes={sleepTimerMinutes}
        remainingMs={sleepTimerRemaining}
        onSet={setSleepTimer}
        onCancel={cancelSleepTimer}
      />
      <SunriseWakeActions sunrise={sunrise} onManage={() => setSunrisePanelOpen(true)} />
      <MorningCardDialog
        card={morningCard.card}
        onClose={morningCard.close}
        onReplay={worldEventsActive ? replayWorldEvent : null}
      />

      <div hidden={showUtilities || sunrisePanelOpen || sleepTimerPanelOpen} className={`first-visit-whisper ${firstVisit ? 'visible' : ''}`} aria-hidden={!firstVisit}>
        <h1 className="first-visit-title">This Quiet World</h1>
        <div className="first-visit-hint">A small night world, already running. It’s yours, and it keeps going while you sleep.</div>
        {soundHintVisible && <div className="first-visit-sound">Tap anywhere for sound.</div>}
        <div className="first-visit-secondary">Double-tap for fullscreen.</div>
      </div>

      <div className={`shower-note ${(lanternNotes.visible || showerNote.visible) && !showUtilities ? 'visible' : ''} ${lanternNotes.visible ? 'wraps' : ''}`} aria-hidden={!(lanternNotes.visible || showerNote.visible)}>
        {lanternNotes.visible ? lanternNotes.text : showerNote.text}
      </div>
      {holdGlow && (
        <div
          key={holdGlow.id}
          className={`hold-glow ${holdGlow.phase}`}
          style={{ left: holdGlow.x, top: holdGlow.y }}
          aria-hidden="true"
        />
      )}

      {asleep && (
        <GoodNight
          soundOn={soundOn}
          timerText={sleepTimerActive ? `The sound fades in ${formatSleepRemaining(sleepTimerRemaining)}` : null}
          screenStaysOn={keepAwake && wakeLockActive}
          onTimer={(minutes) => { if (minutes === null) cancelSleepTimer(); else setSleepTimer(minutes) }}
          onWake={wakeFromGoodNight}
        />
      )}

      <div className={`sound-hint ${soundHintVisible && !firstVisit && !showUtilities ? 'visible' : ''}`} aria-hidden={!soundHintVisible || firstVisit}>
        tap for sound
      </div>

      <div
        className={`brand-whisper ${interfaceAwake && !firstVisit ? 'visible' : ''}`}
        aria-hidden="true"
      >
        <span>this quiet world</span>
      </div>

      <section
        id="sky-picker"
        className={`utility-panel sky-panel ${skyOpen ? 'visible' : ''}`}
        aria-hidden={!skyOpen}
        inert={!skyOpen}
        aria-label="Choose the sky"
      >
        <div className="utility-section">
          <div className="utility-section-title">Sky</div>
          <p className="sky-moon">Tonight’s moon: {moon.name}, {Math.round(moon.illumination * 100)}% lit</p>
          <div className="sky-choices" role="group" aria-label="Choose the sky">
            <button type="button" className={`sky-choice ${aliveOn ? 'active' : ''}`} onClick={() => { if (!aliveOn) toggleAlive() }} aria-label="This world: let it live on its own" aria-pressed={aliveOn}>
              <Orbit size={17} strokeWidth={1.5} />
              <span>This world</span>
            </button>
            <button type="button" className={`sky-choice ${!aliveOn && scene === 'rain' ? 'active' : ''}`} onClick={() => chooseScene('rain')} aria-label="Rain scene" aria-pressed={!aliveOn && scene === 'rain'}>
              <CloudRain size={17} strokeWidth={1.5} />
              <span>Rain</span>
            </button>
            <button type="button" className={`sky-choice ${!aliveOn && scene === 'snow' ? 'active' : ''}`} onClick={() => chooseScene('snow')} aria-label="Snow scene" aria-pressed={!aliveOn && scene === 'snow'}>
              <Snowflake size={17} strokeWidth={1.5} />
              <span>Snow</span>
            </button>
            <button type="button" className={`sky-choice ${!aliveOn && scene === 'ember' ? 'active' : ''}`} onClick={() => chooseScene('ember')} aria-label="Ember scene" aria-pressed={!aliveOn && scene === 'ember'}>
              <Flame size={17} strokeWidth={1.5} />
              <span>Ember</span>
            </button>
            <button type="button" className={`sky-choice ${blackoutActive ? 'active' : ''}`} onClick={chooseBlackout} aria-label="Black: clear the visible world to pure black" aria-pressed={blackoutActive}>
              <Circle size={17} strokeWidth={1.5} />
              <span>Pure black</span>
            </button>
          </div>
          {!aliveOn && (
            <div className="sky-choices sky-layers" role="group" aria-label="Add to the scene">
              <button type="button" className={`sky-choice ${layers.moon ? 'active' : ''}`} onClick={() => toggleLayer('moon')} aria-label="Toggle moon" aria-pressed={layers.moon}>
                <Moon size={17} strokeWidth={1.5} />
                <span>Moon</span>
              </button>
              <button type="button" className={`sky-choice ${layers.storm ? 'active' : ''}`} onClick={() => toggleLayer('storm')} aria-label="Toggle storm layer" aria-pressed={layers.storm}>
                <CloudLightning size={17} strokeWidth={1.5} />
                <span>Storm</span>
              </button>
              <button type="button" className={`sky-choice ${layers.fireflies ? 'active' : ''}`} onClick={() => toggleLayer('fireflies')} aria-label="Toggle fireflies layer" aria-pressed={layers.fireflies}>
                <Sparkles size={17} strokeWidth={1.5} />
                <span>Fireflies</span>
              </button>
            </div>
          )}
          <p className="sky-note">
            {aliveOn
              ? 'Weather, creatures and rare moments come and go on their own.'
              : 'This world keeps going underneath. The morning card still tells you what it did.'}
          </p>
        </div>
      </section>

      <section
        id="pitchblack-utilities"
        className={`utility-panel ${showUtilities ? 'visible' : ''}`}
        aria-hidden={!showUtilities}
        inert={!showUtilities}
        aria-label="This quiet world settings"
      >
        <div className="utility-section">
          <div className="utility-section-title">Sleep</div>
          <button
            type="button"
            className="utility-menu-row"
            onClick={() => { setShowUtilities(false); setSleepTimerPanelOpen(true) }}
          >
            <span className="utility-menu-copy">
              <strong>Sleep timer</strong>
              <small>Fade nighttime sound away</small>
            </span>
            <span className={`utility-menu-state ${sleepTimerActive ? 'active' : ''}`}>
              {sleepTimerActive ? `${formatSleepRemaining(sleepTimerRemaining)} left` : 'Off'}
            </span>
          </button>
          <button
            type="button"
            className="utility-menu-row"
            onClick={() => { setShowUtilities(false); morningCard.openLatest() }}
          >
            <span className="utility-menu-copy">
              <strong>While you slept</strong>
              <small>What happened in your world</small>
            </span>
            <span className="utility-menu-state" aria-hidden="true">›</span>
          </button>
        </div>

        <div className="utility-section">
          <div className="utility-section-title">Wake</div>
          <button
            type="button"
            className="utility-menu-row"
            onClick={() => { setShowUtilities(false); setSunrisePanelOpen(true) }}
          >
            <span className="utility-menu-copy">
              <strong>Sunrise alarm</strong>
              <small>Wake with dawn and morning birds</small>
            </span>
            <span className={`utility-menu-state ${sunrise.active ? 'active' : ''}`}>
              {sunrise.active && (sunrise.runtime.snoozeWakeAt ?? sunrise.runtime.plan?.wakeAt)
                ? formatUtilityWakeTime(sunrise.runtime.snoozeWakeAt ?? sunrise.runtime.plan!.wakeAt)
                : 'Off'}
            </span>
          </button>
        </div>

        <div className="utility-section">
          <div className="utility-section-title">Utilities</div>
          {sharedSkyOn && (
            <button
              type="button"
              className={`utility-menu-row ${lanternSentAt !== null ? 'active' : ''}`}
              onClick={() => {
                if (!canSendLantern()) return
                setShowUtilities(false)
                void sendLantern()
                setLanternSentAt(worldClock.wallNow())
              }}
              aria-label="Send up a fire lantern"
            >
              <span className="utility-menu-copy">
                <strong>Send up a lantern</strong>
                <small>Everyone awake here tonight will see it</small>
              </span>
              <span className="utility-menu-state">{lanternSentAt !== null && !canSendLantern() ? 'Rising' : ''}</span>
            </button>
          )}
          <button
            type="button"
            className={`utility-menu-row ${showClock ? 'active' : ''}`}
            onClick={() => {
              entryClockClaimedRef.current = true
              setShowClock((value) => !value)
            }}
            aria-label="Toggle clock"
            aria-pressed={showClock}
          >
            <span className="utility-menu-copy">
              <strong>Clock</strong>
              <small>A dim bedside clock</small>
            </span>
            <span className="quiet-switch" aria-hidden="true"><i /></span>
          </button>

          <button
            type="button"
            className="utility-menu-row"
            onClick={() => { setShowUtilities(false); void goFullscreen() }}
            aria-label={fullscreenOn ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            <span className="utility-menu-copy">
              <strong>Fullscreen</strong>
              <small>Or double-tap anywhere</small>
            </span>
            <span className="utility-menu-state">{fullscreenOn ? 'On' : 'Off'}</span>
          </button>

          <label className="utility-volume-control">
            <span className="utility-menu-copy">
              <strong>Volume</strong>
              <small>Nighttime ambience</small>
            </span>
            <span className="utility-volume-slider">
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={Math.round(volume * 100)}
                onChange={(event) => {
                  if (soundOn) unlockPitchAudio()
                  setVolume(Number(event.target.value) / 100)
                }}
                aria-label="Nighttime ambience volume"
              />
              <output>{Math.round(volume * 100)}%</output>
            </span>
          </label>

          <button
            type="button"
            className={`utility-menu-row ${keepAwake ? 'active' : ''}`}
            onClick={toggleKeepAwake}
            aria-pressed={wakeLockSupported ? keepAwake : undefined}
            disabled={!wakeLockSupported}
          >
            <span className="utility-menu-copy">
              <strong>Keep screen on</strong>
              <small>{!wakeLockSupported
                ? 'Not available in this browser'
                : wakeLockActive
                  ? 'On while there is sound. Best plugged in'
                  : keepAwake
                    ? 'Waiting for the browser to agree'
                    : 'Off: the sound stops if a phone locks'}</small>
            </span>
            {wakeLockSupported
              ? <span className="quiet-switch" aria-hidden="true"><i /></span>
              : <span className="utility-menu-state">Unavailable</span>}
          </button>

          <a className="utility-menu-row utility-menu-link" href="/#story">
            <span className="utility-menu-copy">
              <strong>What is this place?</strong>
              <small>The world, its nights, and how to sleep with it</small>
            </span>
            <span className="utility-menu-state" aria-hidden="true">›</span>
          </a>

          <a className="utility-menu-row utility-menu-link" href="/about/">
            <span className="utility-menu-copy">
              <strong>About</strong>
              <small>How This Quiet World works</small>
            </span>
            <span className="utility-menu-state" aria-hidden="true">›</span>
          </a>
        </div>
      </section>
      {(sunrise.runtime.lifecycle === 'holding' || snoozeConfirmationVisible) && (
        <nav
          className={`control-dock sunrise-alarm-dock visible ${snoozeConfirmationVisible && sunrise.runtime.lifecycle !== 'holding' ? 'confirming-snooze' : ''}`}
          aria-label={sunrise.runtime.lifecycle === 'holding' ? 'Wake-up controls' : 'Snooze confirmation'}
          role={snoozeConfirmationVisible && sunrise.runtime.lifecycle !== 'holding' ? 'status' : undefined}
        >
          {sunrise.runtime.lifecycle === 'holding' ? (
            <>
              <div className="sunrise-alarm-message" aria-live="polite">
                <span>Good morning</span>
                {(sunrise.runtime.snoozeWakeAt ?? sunrise.runtime.plan?.wakeAt) && (
                  <strong>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(sunrise.runtime.snoozeWakeAt ?? sunrise.runtime.plan!.wakeAt)}</strong>
                )}
              </div>
              <div className="dock-divider sunrise-alarm-divider" aria-hidden="true" />
              <button type="button" className="sunrise-dock-snooze" onClick={sunrise.snooze}>
                <span>Snooze · 9 min</span>
              </button>
              <button type="button" className="sunrise-dock-finish" onClick={sunrise.finish}>
                <span>Finish</span>
              </button>
            </>
          ) : (
            <div className="sunrise-snooze-confirmation">
              <span>Waking again at</span>
              {sunrise.runtime.snoozeWakeAt && (
                <strong>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(sunrise.runtime.snoozeWakeAt)}</strong>
              )}
            </div>
          )}
        </nav>
      )}
      <nav className={`control-dock main-control-dock ${interfaceAwake && sunrise.runtime.lifecycle !== 'holding' && !snoozeConfirmationVisible ? 'visible' : ''} ${aliveOn ? 'alive-running' : ''}`} aria-label="This quiet world controls">
        <button
          type="button"
          className={`sky-chip ${skyOpen ? 'active' : ''}`}
          onClick={() => { setShowUtilities(false); setSkyOpen((value) => !value) }}
          aria-expanded={skyOpen}
          aria-controls="sky-picker"
          aria-label={`Sky: ${skyChip.name}${skyChip.detail ? `, ${skyChip.detail}` : ''}. Choose the sky`}
        >
          {skyChip.icon}
          <b>{skyChip.name}</b>
          {skyChip.detail && <small>{skyChip.detail}</small>}
        </button>
        <div className="dock-essentials">
        <button type="button" className={soundOn ? 'active' : ''} onClick={toggleSound} aria-label={soundOn ? 'Mute nighttime sound' : 'Enable nighttime sound'} aria-pressed={soundOn}>
          {soundOn ? <Volume2 size={17} strokeWidth={1.5} /> : <VolumeX size={17} strokeWidth={1.5} />}
          <span>{soundOn ? 'Sound' : 'Muted'}</span>
        </button>
        <button type="button" onClick={sayGoodNight} aria-label="Good night: dim the world and hide the controls">
          <MoonStar size={17} strokeWidth={1.5} />
          <span>Good night</span>
        </button>
        <button
          type="button"
          className={`more-control ${showUtilities ? 'active' : ''}`}
          onClick={() => { setSkyOpen(false); setShowUtilities((value) => !value) }}
          aria-expanded={showUtilities}
          aria-controls="pitchblack-utilities"
          aria-label="More settings"
        >
          <span className="more-glyph" aria-hidden="true">•••</span>
          <span>More</span>
        </button>
        </div>
      </nav>
    </main>
  )
}

export default App

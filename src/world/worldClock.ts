// The one clock the world runs on.
//
// Everything that moves the world forward (clock reads, timers, scene frames,
// CSS animations) goes through here instead of performance.now(), Date.now(),
// window.setTimeout or requestAnimationFrame. Normally it simply reads real
// time. With ?time=manual it stands still until something calls step(), which
// is how the recorder will render a 12-hour night frame by frame, faster (or
// slower) than real time, with the world unable to tell the difference.
//
// Web Audio is NOT on this clock: AudioContext.currentTime follows the sound
// hardware. Timers that only tidy up audio nodes after a fade use realClock.
// Recordings render their sound separately from the world's event log.
//
// The lint config forbids the raw APIs everywhere except this file.

type Timer = { id: number; at: number; callback: () => void; every: number | null }
type FrameListener = (time: number) => void

const MAX_TIMERS_PER_STEP = 100_000

export type WorldClockOptions = {
  /** 'manual' freezes time until step() is called. */
  mode: 'real' | 'manual'
  /** Wall-clock start for manual mode, in epoch ms. Defaults to the real time at creation. */
  wallStart?: number
  /** Real-time sources, injectable for tests. */
  realNow?: () => number
  realWallNow?: () => number
}

export function createWorldClock(options: WorldClockOptions) {
  const realNow = options.realNow ?? (() => performance.now())
  const realWallNow = options.realWallNow ?? (() => Date.now())
  const manual = options.mode === 'manual'

  // Manual time starts where real time was at creation, so anything already
  // stored against real timestamps (saved worlds, alarms) still lines up.
  const monotonicStart = realNow()
  const wallStart = options.wallStart ?? realWallNow()
  let elapsed = 0
  let nextTimerId = 1_000_000_000 // Never collides with browser timer ids.
  const timers = new Map<number, Timer>()
  const frameListeners = new Set<FrameListener>()
  let stepping = false

  function now() {
    return manual ? monotonicStart + elapsed : realNow()
  }

  function wallNow() {
    return manual ? wallStart + elapsed : realWallNow()
  }

  function addTimer(callback: () => void, delay: number, every: number | null) {
    const id = nextTimerId++
    const wait = Math.max(0, Number.isFinite(delay) ? delay : 0)
    timers.set(id, { id, at: elapsed + wait, callback, every })
    return id
  }

  function nextDueTimer(limit: number): Timer | null {
    let due: Timer | null = null
    for (const timer of timers.values()) {
      if (timer.at > limit) continue
      if (!due || timer.at < due.at || (timer.at === due.at && timer.id < due.id)) due = timer
    }
    return due
  }

  // CSS animations and transitions are paused and seeked by hand, so stars and
  // planes cross the sky at world speed. Newly seen animations start from zero.
  function advanceDocumentAnimations(ms: number) {
    if (typeof document === 'undefined' || !document.getAnimations) return
    for (const animation of document.getAnimations()) {
      if (animation.playState !== 'paused') animation.pause()
      const current = typeof animation.currentTime === 'number' ? animation.currentTime : 0
      animation.currentTime = current + ms
    }
  }

  const clock = {
    manual,
    now,
    wallNow,
    wallDate: () => new Date(wallNow()),

    setTimeout(callback: () => void, delay = 0): number {
      return manual ? addTimer(callback, delay, null) : window.setTimeout(callback, delay)
    },
    clearTimeout(id: number | null | undefined) {
      if (id === null || id === undefined) return
      if (manual) timers.delete(id)
      else window.clearTimeout(id)
    },
    setInterval(callback: () => void, every: number): number {
      return manual ? addTimer(callback, every, Math.max(1, every)) : window.setInterval(callback, every)
    },
    clearInterval(id: number | null | undefined) {
      if (id === null || id === undefined) return
      if (manual) timers.delete(id)
      else window.clearInterval(id)
    },

    /** Manual mode: the frame scheduler listens here instead of requestAnimationFrame. */
    onManualFrame(listener: FrameListener) {
      frameListeners.add(listener)
      return () => { frameListeners.delete(listener) }
    },

    /**
     * Manual mode only. Moves the world forward by `ms`: fires every timer that
     * falls due (in time order, at its own moment), advances CSS animations,
     * then draws one frame at the new time.
     */
    step(ms: number) {
      if (!manual) throw new Error('worldClock.step() needs ?time=manual')
      if (stepping) throw new Error('worldClock.step() called from inside a step')
      if (!(ms >= 0)) throw new Error(`worldClock.step() needs a duration >= 0, got ${ms}`)
      stepping = true
      try {
        const target = elapsed + ms
        let fired = 0
        for (let timer = nextDueTimer(target); timer; timer = nextDueTimer(target)) {
          if (++fired > MAX_TIMERS_PER_STEP) throw new Error('worldClock: runaway timers in one step')
          elapsed = Math.max(elapsed, timer.at)
          if (timer.every === null) timers.delete(timer.id)
          else timer.at += timer.every
          try { timer.callback() } catch (error) { queueMicrotask(() => { throw error }) }
        }
        elapsed = target
        advanceDocumentAnimations(ms)
        const time = now()
        for (const listener of [...frameListeners]) listener(time)
      } finally {
        stepping = false
      }
    },

    /** Manual mode: number of timers waiting. Useful for tests and the recorder. */
    pendingTimers: () => timers.size,
  }
  return clock
}

export type WorldClock = ReturnType<typeof createWorldClock>

function clockFromLocation(): WorldClock {
  if (typeof window === 'undefined') return createWorldClock({ mode: 'real' })
  const params = new URLSearchParams(window.location?.search ?? '')
  const start = params.get('timeStart')
  const parsed = start ? Date.parse(start) : Number.NaN
  if (params.get('time') !== 'manual') {
    // ?timeStart alone previews another date in real time (a shower's peak night).
    if (!Number.isFinite(parsed)) return createWorldClock({ mode: 'real' })
    const offset = parsed - Date.now()
    return createWorldClock({ mode: 'real', realWallNow: () => Date.now() + offset })
  }
  const clock = createWorldClock({ mode: 'manual', wallStart: Number.isFinite(parsed) ? parsed : undefined })
  // The recorder (and browser tests) drive time from outside the page.
  ;(window as Window & { __tqwClock?: WorldClock }).__tqwClock = clock
  return clock
}

export const worldClock = clockFromLocation()

/**
 * Real time, for the few things that must not follow the world: tidying up
 * Web Audio nodes after a fade (which runs on the sound card's clock), and
 * measuring real input or CPU timing.
 */
const realTime = {
  now: () => performance.now(),
  setTimeout: (callback: () => void, delay = 0) => window.setTimeout(callback, delay),
  clearTimeout: (id: number | null | undefined) => { if (id !== null && id !== undefined) window.clearTimeout(id) },
  setInterval: (callback: () => void, every: number) => window.setInterval(callback, every),
  clearInterval: (id: number | null | undefined) => { if (id !== null && id !== undefined) window.clearInterval(id) },
}

// Recording (?record=1 on the manual clock): sound is rendered offline in
// step with the world, so its tidy-up timers must follow world time too.
const recordingOnWorldTime = worldClock.manual && typeof window !== 'undefined'
  && new URLSearchParams(window.location?.search ?? '').get('record') === '1'

export const realClock: typeof realTime = recordingOnWorldTime
  ? {
      now: () => worldClock.now(),
      setTimeout: (callback, delay = 0) => worldClock.setTimeout(callback, delay),
      clearTimeout: (id) => worldClock.clearTimeout(id),
      setInterval: (callback, every) => worldClock.setInterval(callback, every),
      clearInterval: (id) => worldClock.clearInterval(id),
    }
  : realTime

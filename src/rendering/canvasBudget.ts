import { realClock, worldClock } from '../world/worldClock'

// All procedural layers share a rendering budget. RAM alone is not a useful
// graphics benchmark (and Firefox does not expose navigator.deviceMemory).
const PROFILES = [
  { name: 'full', fps: 60, pixels: 4_000_000, totalPixels: 16_000_000 },
  { name: 'balanced', fps: 30, pixels: 1_500_000, totalPixels: 8_000_000 },
  { name: 'low', fps: 30, pixels: 750_000, totalPixels: 4_000_000 },
] as const

// Steps down fast, climbs back slowly. Two slow windows in a row lower the
// quality; a minute and a half of easy frames raises it a level again, so one
// heavy moment (a big fire, a storm) doesn't blur the rest of the night. It
// climbs at most a few times a visit, so a device that can't keep up doesn't
// keep flipping between the two.
const RECOVER_AFTER_MS = 90_000
const MAX_RECOVERIES = 3

export class RenderGovernor {
  level: number
  /** The lowest it may climb back to (a ?quality= choice, or a slow platform). */
  floor: number
  private duration = 0
  private slowDuration = 0
  private work = 0
  private frames = 0
  // Two slow windows in a row before stepping down: one bad stretch (a big
  // audio decode, a tab switch) mustn't blur the whole visit.
  private strikes = 0
  private easyFor = 0
  private recoveries = 0

  constructor(level = 0) { this.level = level; this.floor = level }

  resetSamples() { this.duration = 0; this.slowDuration = 0; this.work = 0; this.frames = 0; this.strikes = 0; this.easyFor = 0 }

  observe(frameGap: number, workMs: number): boolean {
    const sample = Math.min(250, Math.max(0, frameGap))
    const budget = 1000 / PROFILES[this.level].fps
    this.duration += sample
    this.work += workMs
    this.frames += 1
    if (frameGap > budget * 1.5 || workMs > budget * 0.8) this.slowDuration += sample
    if (this.duration < 1800) return false
    const window = this.duration
    const slowShare = this.slowDuration / window
    const meanWork = this.work / Math.max(1, this.frames)
    this.duration = 0
    this.slowDuration = 0
    this.work = 0
    this.frames = 0
    const overloaded = slowShare > 0.4
    this.strikes = overloaded ? this.strikes + 1 : 0
    if (this.strikes >= 2 && this.level < PROFILES.length - 1) {
      this.strikes = 0
      this.easyFor = 0
      this.level += 1
      return true
    }
    // Easy: hardly a late frame, and the work would fit the level above with room.
    const above = PROFILES[Math.max(0, this.level - 1)]
    const easy = slowShare < 0.05 && meanWork < (1000 / above.fps) * 0.25
    this.easyFor = easy ? this.easyFor + window : 0
    if (this.easyFor >= RECOVER_AFTER_MS && this.level > this.floor && this.recoveries < MAX_RECOVERIES) {
      this.easyFor = 0
      this.recoveries += 1
      this.level -= 1
      return true
    }
    return false
  }
}

const governor = new RenderGovernor()
type Surface = { resize: () => void }
const surfaces = new Set<Surface>()
let initialized = false

function publishBudget() {
  document.documentElement.dataset.renderQuality = PROFILES[governor.level].name
  for (const surface of surfaces) surface.resize()
}

function initialize() {
  if (initialized) return
  initialized = true
  const quality = new URLSearchParams(window.location.search).get('quality')
  // Start ARM/Linux conservatively, including Raspberry Pi Firefox. Other
  // platforms use measured frame delivery rather than a RAM/browser guess.
  const armLinux = /Linux/i.test(navigator.userAgent) && /aarch64|armv[78]|arm64/i.test(navigator.userAgent)
  governor.level = quality === 'low' ? 2 : quality === 'balanced' || armLinux ? 1 : 0
  governor.floor = governor.level
  publishBudget()
  // Manual time (recording): frames come from worldClock.step(), never from the
  // display, and quality stays fixed so a long render can't change mid-way.
  if (worldClock.manual) {
    worldClock.onManualFrame(frame)
    return
  }
  lastInputAt = realClock.now()
  const touched = () => { lastInputAt = realClock.now() }
  for (const input of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) {
    window.addEventListener(input, touched, { capture: true, passive: true })
  }
  document.addEventListener('visibilitychange', () => {
    resetFrameTiming()
    if (document.visibilityState === 'hidden') {
      // eslint-disable-next-line no-restricted-properties -- the one real frame source
    if (nativeFrame) window.cancelAnimationFrame(nativeFrame)
      nativeFrame = 0
    } else {
      schedule()
    }
  })
}

// CSS geometry and terrain simulation always stay in logical pixels.
export function canvasPixelRatio(width: number, height: number, preferred: number) {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const profile = PROFILES[governor.level]
  const pixelBudget = Math.min(
    memory !== undefined && memory <= 4 ? 2_000_000 : 4_000_000,
    profile.pixels,
    profile.totalPixels / Math.max(1, surfaces.size),
  )
  return Math.min(window.devicePixelRatio || 1, preferred, Math.sqrt(pixelBudget / Math.max(1, width * height)))
}

// Change backing stores without resetting particles, weather, water or clocks.
export function createCanvasSurface(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  preferred: number,
  onRasterChange?: () => void,
) {
  initialize()
  let width = window.innerWidth
  let height = window.innerHeight
  let previousRatio = 0
  const surface: Surface = {
    resize() {
      const ratio = canvasPixelRatio(width, height, preferred)
      const pixelsWide = Math.max(1, Math.floor(width * ratio))
      const pixelsHigh = Math.max(1, Math.floor(height * ratio))
      if (canvas.width === pixelsWide && canvas.height === pixelsHigh && previousRatio === ratio) return
      canvas.width = pixelsWide
      canvas.height = pixelsHigh
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      previousRatio = ratio
      onRasterChange?.()
    },
  }
  surfaces.add(surface)
  publishBudget()
  return {
    resize(nextWidth: number, nextHeight: number) {
      width = nextWidth
      height = nextHeight
      surface.resize()
    },
    dispose() {
      surfaces.delete(surface)
      canvas.width = canvas.height = 1
      publishBudget()
    },
  }
}

// Nobody has touched anything for a while: they are watching from a pillow, or
// asleep. Fewer frames look the same from there and spare the battery. Not
// lower than 30: the weather's own steps are sized for it. The page is marked
// too, so the stars can stop twinkling (App.css), which costs even more.
const REST_AFTER_MS = 3 * 60_000
const REST_FPS = 30
let restAsked = false
let lastInputAt = 0
let resting = false

export function frameRate(profileFps: number, sinceInputMs: number, asked: boolean) {
  return asked || sinceInputMs >= REST_AFTER_MS ? Math.min(profileFps, REST_FPS) : profileFps
}

/** Good night: rest now, rather than after a few quiet minutes. */
export function restScene(asked: boolean) {
  restAsked = asked
  lastInputAt = realClock.now()
}

let nextHandle = 0
let nativeFrame = 0
let dispatching = false
let lastNativeTime = 0
let lastDrawTime = Number.NEGATIVE_INFINITY
let lastWorkMs = 0
// Frames aren't judged until the page has settled: the first seconds after it
// opens (or comes back to the front) are busy building land, decoding sound
// and drawing for the first time, and say nothing about the device.
const SETTLE_MS = 8_000
let settledAt = -1
const callbacks = new Map<number, FrameRequestCallback>()

function resetFrameTiming() {
  lastNativeTime = 0
  lastDrawTime = Number.NEGATIVE_INFINITY
  lastWorkMs = 0
  settledAt = -1
  governor.resetSamples()
}

function schedule() {
  if (worldClock.manual) return
  if (!nativeFrame && !dispatching && callbacks.size && document.visibilityState !== 'hidden') {
    // eslint-disable-next-line no-restricted-properties -- the one real frame source
    nativeFrame = window.requestAnimationFrame(frame)
  }
}

function frame(time: number) {
  nativeFrame = 0
  if (!worldClock.manual && document.visibilityState === 'hidden') { resetFrameTiming(); return }
  if (settledAt < 0) settledAt = time + SETTLE_MS
  if (!worldClock.manual && lastNativeTime && time >= settledAt && governor.observe(time - lastNativeTime, lastWorkMs)) publishBudget()
  lastNativeTime = time
  lastWorkMs = 0
  const profileFps = PROFILES[governor.level].fps
  const quietFor = realClock.now() - lastInputAt
  const nowResting = !worldClock.manual && (restAsked || quietFor >= REST_AFTER_MS)
  if (nowResting !== resting) {
    resting = nowResting
    document.documentElement.toggleAttribute('data-resting', resting)
  }
  const interval = 1000 / (worldClock.manual ? profileFps : frameRate(profileFps, quietFor, restAsked))
  // Tolerance avoids accidentally halving frame rate due to timestamp jitter.
  if (time - lastDrawTime >= interval - 0.75) {
    lastDrawTime = time
    const started = realClock.now()
    const handles = [...callbacks.keys()]
    dispatching = true
    for (const handle of handles) {
      const callback = callbacks.get(handle)
      if (!callback) continue // A preceding layer may have cancelled it.
      callbacks.delete(handle)
      try { callback(time) } catch (error) {
        // One broken layer must not strand the other layers' pending callbacks.
        queueMicrotask(() => { throw error })
      }
    }
    dispatching = false
    lastWorkMs = realClock.now() - started
  }
  if (!callbacks.size) resetFrameTiming()
  schedule()
}

export function requestSceneFrame(callback: FrameRequestCallback): number {
  initialize()
  const handle = ++nextHandle
  callbacks.set(handle, callback)
  schedule()
  return handle
}

export function cancelSceneFrame(handle: number) {
  callbacks.delete(handle)
  if (!callbacks.size && !dispatching) {
    // eslint-disable-next-line no-restricted-properties -- the one real frame source
    if (nativeFrame) window.cancelAnimationFrame(nativeFrame)
    nativeFrame = 0
    resetFrameTiming()
  }
}

import { cabinSpot, clamp01, lakeTopY, nearGroundY, seededFrac, shoreCoverY, shoreTrackY, shoreTreesPath, smoothStep } from './distantLandscape'
import { ambientTrainSignal } from './ambientLifeSignal'
import { festiveTrain } from './christmas'
import { worldClock } from './worldClock'

/**
 * Life on the far shore, told only in light: a night train running along the
 * water, its windows flickering between the trees and doubled in the lake, and
 * the cabin where someone wakes, puts a light on, pads about, and goes back to
 * bed. Both are drawn into the night-land layer above the land.
 */

const WINDOW = '255, 214, 156'
const LAMP = '255, 186, 112'

let trainScratch: HTMLCanvasElement | null = null

/** Test hooks: ?test=train always shows the eyes in the beam. */
export const shoreTest = { eyes: false }

type TrainWindow = { x: number; y: number; glow: number }
type Bulb = { x: number; y: number; rgb: string; level: number }

/** Christmas lights: red, gold, green, blue, warm white. */
const BULBS = ['255, 82, 72', '255, 200, 90', '110, 220, 120', '120, 160, 255', '255, 236, 210']

function trainScale(height: number) {
  return Math.max(0.62, Math.min(1.25, height / 1080))
}

/**
 * The train along the shore. Mostly it is only a string of warm windows and a
 * headlamp in the black; when the land is lit, its dark body shows too.
 */
export function drawShoreTrain(ctx: CanvasRenderingContext2D, width: number, height: number, landLit: number, chop: number, ice: number, now: number) {
  const signal = ambientTrainSignal
  if (!signal.active || signal.alpha < 0.002) return
  const alpha = signal.alpha
  const dir = signal.direction
  const s = trainScale(height)
  const seed = signal.id * 17.31 + 4.7
  const coaches = 4 + Math.floor(seededFrac(seed + 8.1) * 3)
  const locoLength = 25 * s
  const coachLength = 21 * s
  const gap = 1.8 * s
  const bodyHeight = 6.4 * s
  const head = signal.x
  // The whole train runs from its nose backwards.
  const tailOffset = locoLength + coaches * (coachLength + gap)
  const lakeTop = lakeTopY(width, height)

  // Draw the train into a scratch canvas, then cut away whatever the shore's
  // trees hide, so it slips behind the forest and out through the clearings.
  const ratio = ctx.canvas.width / width
  if (!trainScratch) trainScratch = document.createElement('canvas')
  const scratch = trainScratch
  if (scratch.width !== ctx.canvas.width || scratch.height !== ctx.canvas.height) {
    scratch.width = ctx.canvas.width
    scratch.height = ctx.canvas.height
  }
  const t = scratch.getContext('2d')
  if (!t) return
  t.setTransform(1, 0, 0, 1, 0, 0)
  t.clearRect(0, 0, scratch.width, scratch.height)
  t.setTransform(ratio, 0, 0, ratio, 0, 0)

  const windows: TrainWindow[] = []
  const along = (offset: number) => head - dir * offset
  // Each car follows the track's grade under its own middle.
  const carTop = (x0: number, x1: number) => shoreTrackY((x0 + x1) / 2, width, height) - bodyHeight

  // Body: barely-there black, only visible against lit land.
  const bodyAlpha = 0.25 + landLit * 0.75
  for (let car = 0; car <= coaches; car++) {
    const isLoco = car === 0
    const start = isLoco ? 0 : locoLength + gap + (car - 1) * (coachLength + gap)
    const length = isLoco ? locoLength : coachLength
    const a = along(start)
    const b = along(start + length)
    const x0 = Math.min(a, b)
    const x1 = Math.max(a, b)
    if (x1 < -20 || x0 > width + 20) continue
    const top = carTop(x0, x1)
    t.fillStyle = `rgba(9, 11, 13, ${bodyAlpha.toFixed(3)})`
    t.beginPath()
    if (isLoco) {
      // A rounded nose in the direction of travel.
      const nose = dir > 0 ? x1 : x0
      const back = dir > 0 ? x0 : x1
      t.moveTo(back, top + bodyHeight)
      t.lineTo(back, top)
      t.lineTo(nose - dir * 5 * s, top)
      t.quadraticCurveTo(nose, top + 0.5 * s, nose, top + bodyHeight)
      t.closePath()
    } else {
      t.roundRect(x0, top, x1 - x0, bodyHeight, 1.2 * s)
    }
    t.fill()

    // Windows: a row of warm panes, a few dark, a few dimmer (blinds down).
    if (isLoco) {
      const cabX = dir > 0 ? x1 - 7 * s : x0 + 7 * s
      windows.push({ x: cabX, y: top + bodyHeight * 0.34, glow: 0.55 })
      continue
    }
    const panes = 6
    for (let pane = 0; pane < panes; pane++) {
      const roll = seededFrac(seed + car * 9.7 + pane * 1.31)
      if (roll < 0.14) continue
      const px = x0 + (x1 - x0) * ((pane + 0.7) / (panes + 0.4))
      windows.push({ x: px, y: top + bodyHeight * 0.4, glow: roll < 0.3 ? 0.45 : 1 })
    }
  }

  // At Christmas, some trains have coloured lights strung along their roofs,
  // twinkling in turn (christmas.ts).
  const bulbs: Bulb[] = []
  if (festiveTrain(signal.id, worldClock.wallNow())) {
    const seconds = now / 1000
    const pitch = 3.2 * s
    for (let car = 0; car <= coaches; car++) {
      const isLoco = car === 0
      const start = isLoco ? 0 : locoLength + gap + (car - 1) * (coachLength + gap)
      const length = isLoco ? locoLength * 0.7 : coachLength
      for (let along_ = pitch * 0.5; along_ < length; along_ += pitch) {
        const x = along(start + along_ + (isLoco ? locoLength * 0.3 : 0))
        if (x < -10 || x > width + 10) continue
        const index = bulbs.length
        const top = shoreTrackY(x, width, height) - bodyHeight
        // A gentle chase: each colour brightens in its turn.
        const turn = 0.5 + 0.5 * Math.sin(seconds * 1.4 - (index % 5) * 1.257)
        bulbs.push({ x, y: top - 0.6 * s + Math.sin(along_ * 0.9) * 0.35 * s, rgb: BULBS[index % BULBS.length], level: 0.45 + 0.55 * turn })
      }
    }
    for (const bulb of bulbs) {
      const r = 3.2 * s
      const halo = t.createRadialGradient(bulb.x, bulb.y, 0, bulb.x, bulb.y, r)
      halo.addColorStop(0, `rgba(${bulb.rgb}, ${(0.16 * bulb.level).toFixed(3)})`)
      halo.addColorStop(1, `rgba(${bulb.rgb}, 0)`)
      t.fillStyle = halo
      t.fillRect(bulb.x - r, bulb.y - r, r * 2, r * 2)
      t.fillStyle = `rgba(${bulb.rgb}, ${(0.9 * bulb.level).toFixed(3)})`
      t.fillRect(bulb.x - 0.65 * s, bulb.y - 0.65 * s, 1.3 * s, 1.3 * s)
    }
  }

  const visible = (x: number, y: number) => shoreCoverY(x, width, height) >= y + 0.5

  // A warm haze along the lit carriages.
  t.globalCompositeOperation = 'lighter'
  for (const w of windows) {
    const r = 6 * s
    const haze = t.createRadialGradient(w.x, w.y, 0, w.x, w.y, r)
    haze.addColorStop(0, `rgba(${WINDOW}, ${(0.1 * w.glow).toFixed(3)})`)
    haze.addColorStop(1, `rgba(${WINDOW}, 0)`)
    t.fillStyle = haze
    t.fillRect(w.x - r, w.y - r, r * 2, r * 2)
    t.fillStyle = `rgba(${WINDOW}, ${(0.85 * w.glow).toFixed(3)})`
    t.fillRect(w.x - 1.1 * s, w.y - 0.9 * s, 2.2 * s, 1.9 * s)
  }

  // Headlamp and its beam reaching ahead along the shore; a red lamp at the tail.
  const noseX = head
  const lampY = shoreTrackY(noseX, width, height) - bodyHeight * 0.32
  const beamLength = 150 * s
  const beam = t.createLinearGradient(noseX, 0, noseX + dir * beamLength, 0)
  beam.addColorStop(0, 'rgba(255, 236, 200, 0.2)')
  beam.addColorStop(1, 'rgba(255, 236, 200, 0)')
  t.fillStyle = beam
  t.beginPath()
  t.moveTo(noseX, lampY - 0.8 * s)
  t.lineTo(noseX + dir * beamLength, lampY - 9 * s)
  t.lineTo(noseX + dir * beamLength, lampY + 6 * s)
  t.lineTo(noseX, lampY + 0.8 * s)
  t.closePath()
  t.fill()
  const lamp = t.createRadialGradient(noseX, lampY, 0, noseX, lampY, 5 * s)
  lamp.addColorStop(0, 'rgba(255, 244, 220, 0.95)')
  lamp.addColorStop(0.3, 'rgba(255, 236, 200, 0.35)')
  lamp.addColorStop(1, 'rgba(255, 236, 200, 0)')
  t.fillStyle = lamp
  t.fillRect(noseX - 5 * s, lampY - 5 * s, 10 * s, 10 * s)
  const tailX = along(tailOffset)
  const tailY = shoreTrackY(tailX, width, height) - bodyHeight * 0.3
  t.fillStyle = 'rgba(214, 64, 48, 0.75)'
  t.fillRect(tailX - 0.8 * s, tailY - 0.8 * s, 1.6 * s, 1.6 * s)

  // The shore's trees stand in front of the line.
  t.globalCompositeOperation = 'destination-out'
  t.fillStyle = '#000'
  t.beginPath()
  shoreTreesPath(t, width, height)
  t.fill()
  t.globalCompositeOperation = 'source-over'

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.drawImage(scratch, 0, 0, width, height)
  drawEyesInTheBeam(ctx, width, height, seed, noseX, dir, beamLength, s, alpha)
  ctx.globalAlpha = alpha

  // Doubled in the lake: each window a short wavering streak, broken by rain,
  // drawn long and still on ice.
  ctx.globalCompositeOperation = 'lighter'
  const seconds = now / 1000
  const calm = 1 - chop * 0.65
  for (const w of windows) {
    if (!visible(w.x, w.y)) continue
    const mirrorY = lakeTop + (lakeTop - w.y) * 0.9
    for (let piece = 0; piece < 3; piece++) {
      const y = mirrorY + piece * 2.4 * s
      const wobble = Math.sin(seconds * (1.3 + piece * 0.7) + w.x * 0.08 + piece) * (1.2 + piece * 0.8) * (1 - ice * 0.8) * (1 + chop)
      const a = alpha * w.glow * calm * (0.32 - piece * 0.08) * (0.7 + 0.3 * Math.sin(seconds * 3 + w.x + piece * 2))
      if (a < 0.004) continue
      ctx.fillStyle = `rgba(${WINDOW}, ${a.toFixed(3)})`
      ctx.fillRect(w.x - 1.3 * s + wobble, y, 2.6 * s, (1.1 + ice * 1.6) * s)
    }
  }
  for (const bulb of bulbs) {
    if (!visible(bulb.x, bulb.y)) continue
    const mirrorY = lakeTop + (lakeTop - bulb.y) * 0.9
    const wobble = Math.sin(seconds * 1.6 + bulb.x * 0.07) * 1.4 * (1 - ice * 0.8) * (1 + chop)
    const a = alpha * bulb.level * calm * 0.22
    if (a < 0.004) continue
    ctx.fillStyle = `rgba(${bulb.rgb}, ${a.toFixed(3)})`
    ctx.fillRect(bulb.x - 0.9 * s + wobble, mirrorY, 1.8 * s, (1 + ice * 1.6) * s)
  }
  if (visible(noseX, lampY)) {
    const mirrorY = lakeTop + (lakeTop - lampY) * 0.9
    for (let piece = 0; piece < 6; piece++) {
      const wobble = Math.sin(seconds * 1.7 + piece * 1.3) * (1 + piece * 0.6) * (1 - ice * 0.8) * (1 + chop)
      const a = alpha * calm * 0.34 * (1 - piece / 6)
      ctx.fillStyle = `rgba(255, 238, 206, ${a.toFixed(3)})`
      ctx.fillRect(noseX - (2.2 - piece * 0.15) * s + wobble, mirrorY + piece * 2.6 * s, (4.4 - piece * 0.3) * s, 1.1 * s)
    }
  }
  ctx.restore()
}

/**
 * The cabin. Some nights, in the small hours, a light comes on: a lamp by the
 * bed, then the next room, a shadow crossing the window, a glass of water, and
 * back to bed: the lamp lingers a moment and goes out. Times are fixed by the
 * clock (so a recording shows the same night) and the rooms are tiny.
 */
type CabinNight = { start: number; seed: number; short?: boolean }

// A close thunderclap can wake whoever is in the cabin: a lamp, a look out of
// the window, and back to sleep. Not every time, and not twice in a while.
let thunderWake: number | null = null

export function wakeCabinForThunder(now: number, always = false) {
  if (cabinEventNear(now)) return
  if (thunderWake !== null && now - thunderWake < 20 * 60_000) return
  if (!always && Math.random() > 0.5) return
  // People take a moment to stir after the bang.
  thunderWake = now + 2_200 + Math.random() * 2_500
}

const CABIN_SLOT = 35 * 60_000

function cabinEventNear(now: number, testEvery?: number): CabinNight | null {
  if (thunderWake !== null && now >= thunderWake && now - thunderWake < 60_000) {
    return { start: thunderWake, seed: 9_000 + Math.floor(thunderWake / 1000), short: true }
  }
  if (testEvery) {
    const start = Math.floor(now / testEvery) * testEvery + 1_500
    return { start, seed: Math.floor(now / testEvery) }
  }
  const slot = Math.floor(now / CABIN_SLOT)
  for (const s of [slot, slot - 1]) {
    if (seededFrac(s * 2.113 + 0.77) > 0.32) continue
    const start = s * CABIN_SLOT + seededFrac(s * 4.07 + 1.3) * CABIN_SLOT * 0.8
    if (now >= start && now - start < 120_000) return { start, seed: s }
  }
  return null
}

/** One light's level: a bulb that catches with a flicker, and a soft fade off. */
function bulb(age: number, on: number, off: number) {
  if (age < on || age > off + 900) return 0
  const since = age - on
  const catching = since < 420 ? 0.55 + 0.45 * Math.sign(Math.sin(since * 0.06)) : 1
  const rise = smoothStep(clamp01(since / 160))
  const fall = age > off ? 1 - smoothStep(clamp01((age - off) / 900)) : 1
  return rise * fall * catching
}

/**
 * Some trains, the headlamp sweeps over something in the shore forest that
 * looks back: two pale points of eyeshine that flare in the beam, turn to
 * follow the train, blink, and are gone. Nothing else of it is ever seen.
 */
function drawEyesInTheBeam(ctx: CanvasRenderingContext2D, width: number, height: number, seed: number, noseX: number, dir: number, beamLength: number, s: number, alpha: number) {
  if (!shoreTest.eyes && seededFrac(seed + 31.7) > 0.45) return
  const ex = width * (0.18 + seededFrac(seed + 12.9) * 0.64)
  const cover = shoreCoverY(ex, width, height)
  const ground = shoreTrackY(ex, width, height)
  const ey = cover + Math.max(2, (ground - cover) * (0.3 + seededFrac(seed + 3.3) * 0.35))
  // Ahead of the nose: positive while the beam is coming, negative once past.
  const ahead = dir * (ex - noseX)
  let glow = 0
  if (ahead > 0 && ahead < beamLength) glow = Math.pow(1 - ahead / beamLength, 0.55)
  else if (ahead <= 0) glow = 1 - smoothStep(clamp01(-ahead / (70 * s)))
  if (ahead <= 0 && -ahead > 110 * s) return
  if (glow < 0.01) return
  // One slow blink as the train goes by.
  const blinkAt = 26 * s
  const open = ahead < 0 ? Math.min(1, Math.abs(-ahead - blinkAt) / (5 * s)) : 1
  if (open < 0.08) return
  // Once passed, the gaze follows the train.
  const look = ahead < 0 ? dir * 0.45 * smoothStep(clamp01(-ahead / (30 * s))) : 0
  const r = Math.max(0.8, 0.9 * s)
  const spacing = Math.max(3.6, 4.4 * s)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const side of [-1, 1]) {
    const x = ex + side * spacing / 2 + look * r
    const halo = ctx.createRadialGradient(x, ey, 0, x, ey, 5 * s)
    halo.addColorStop(0, `rgba(206, 236, 190, ${(0.22 * glow * alpha).toFixed(3)})`)
    halo.addColorStop(1, 'rgba(206, 236, 190, 0)')
    ctx.fillStyle = halo
    ctx.fillRect(x - 5 * s, ey - 5 * s, 10 * s, 10 * s)
    ctx.fillStyle = `rgba(228, 248, 214, ${(0.95 * glow * alpha).toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(x, ey, r, r * 0.8 * open, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

export type CabinLights = { bed: number; kitchen: number; shadow: number; shadowIn: 'bed' | 'kitchen' }

export function cabinLightsAt(now: number, testEvery?: number): CabinLights | null {
  const night = cabinEventNear(now, testEvery)
  if (!night) return null
  const age = now - night.start
  const r = (k: number) => seededFrac(night.seed * 3.7 + k * 1.91)
  const short = night.short ?? r(1) < 0.3
  const kitchenOn = 6_000 + r(2) * 5_000
  const kitchenOff = kitchenOn + 12_000 + r(3) * 14_000
  const bedOff = short ? 14_000 + r(4) * 10_000 : kitchenOff + 4_000 + r(5) * 6_000
  const bed = bulb(age, 0, bedOff)
  const kitchen = short ? 0 : bulb(age, kitchenOn, kitchenOff)
  if (bed === 0 && kitchen === 0) return age > 0 && age < bedOff ? { bed, kitchen, shadow: -1, shadowIn: 'bed' } : null
  // Someone crosses a window: on the way to the kitchen, and back again.
  let shadow = -1
  let shadowIn: 'bed' | 'kitchen' = 'kitchen'
  const walkIn = age - (kitchenOn + 1_800)
  const walkBack = age - (kitchenOff + 1_200)
  if (!short && walkIn > 0 && walkIn < 2_200) { shadow = walkIn / 2_200; shadowIn = 'kitchen' }
  else if (!short && walkBack > 0 && walkBack < 2_600) { shadow = 1 - walkBack / 2_600; shadowIn = 'bed' }
  else if (short && age > 3_000 && age < 5_400) { shadow = (age - 3_000) / 2_400; shadowIn = 'bed' }
  return { bed, kitchen, shadow, shadowIn }
}

export function drawCabinLights(ctx: CanvasRenderingContext2D, width: number, height: number, lights: CabinLights, chop: number, ice: number, now: number) {
  const cabin = cabinSpot(width, height)
  const { x, y, size } = cabin
  const lakeTop = lakeTopY(width, height)
  const seconds = now / 1000
  const panes: Array<{ cx: number; level: number; room: 'bed' | 'kitchen'; color: string }> = [
    { cx: x - size * 0.5, level: lights.bed * 0.75, room: 'bed', color: LAMP },
    { cx: x + size * 0.42, level: lights.kitchen, room: 'kitchen', color: WINDOW },
  ]
  const paneW = size * 0.36
  const paneH = size * 0.34
  const paneY = y - size * 0.55
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const pane of panes) {
    if (pane.level < 0.003) continue
    // Light spilling out onto the ground and air around the cabin.
    const r = size * 2.4
    const spill = ctx.createRadialGradient(pane.cx, paneY, 0, pane.cx, paneY, r)
    spill.addColorStop(0, `rgba(${pane.color}, ${(0.09 * pane.level).toFixed(3)})`)
    spill.addColorStop(1, `rgba(${pane.color}, 0)`)
    ctx.fillStyle = spill
    ctx.fillRect(pane.cx - r, paneY - r, r * 2, r * 2)
    ctx.fillStyle = `rgba(${pane.color}, ${(0.9 * pane.level).toFixed(3)})`
    ctx.fillRect(pane.cx - paneW / 2, paneY - paneH / 2, paneW, paneH)
    // Window bars.
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = 'rgba(8, 6, 4, 0.8)'
    ctx.fillRect(pane.cx - 0.25, paneY - paneH / 2, 0.5, paneH)
    // Someone walking past the window.
    if (lights.shadow >= 0 && lights.shadowIn === pane.room) {
      const sx = pane.cx - paneW / 2 + lights.shadow * paneW
      ctx.fillStyle = 'rgba(6, 4, 2, 0.88)'
      ctx.fillRect(sx - paneW * 0.18, paneY - paneH / 2, paneW * 0.36, paneH)
    }
    ctx.globalCompositeOperation = 'lighter'
    // And a little gold on the water below.
    const mirrorY = lakeTop + (lakeTop - paneY) * 0.9
    for (let piece = 0; piece < 3; piece++) {
      const wobble = Math.sin(seconds * (1.1 + piece * 0.6) + pane.cx + piece) * (0.8 + piece * 0.7) * (1 - ice * 0.8) * (1 + chop)
      const a = pane.level * (1 - chop * 0.6) * (0.3 - piece * 0.08)
      ctx.fillStyle = `rgba(${pane.color}, ${a.toFixed(3)})`
      ctx.fillRect(pane.cx - paneW * 0.6 + wobble, mirrorY + piece * 2.2, paneW * 1.2, 1.1)
    }
  }
  ctx.restore()
}

export function shoreLifeActive(now: number, testEvery?: number) {
  return ambientTrainSignal.active || cabinLightsAt(now, testEvery) !== null
}

/**
 * Christmas on the far shore (christmas.ts): a little tree in the woods strung with
 * coloured lights, a star on top, twinkling slowly all night, and its colours
 * doubled faintly in the lake. The tree itself is as black as the land; only
 * its lights show.
 */
type TreeBulb = { dx: number; dy: number; rgb: string; phase: number }

// A close lightning strike knocks the tree's lights out: they stutter, go
// dark, and come back one by one, the star last (StormLayer calls this on a
// big grounded strike, as it wakes the cabin).
let treeOutageAt = Number.NEGATIVE_INFINITY
const OUTAGE_FLICKER = 650
const OUTAGE_DARK = 2_600
const OUTAGE_RETURN = 2_800

export function knockOutTreeLights(now: number) {
  treeOutageAt = now
}

/** How lit light `k` is during an outage: 1 normally. `last` comes back after all the rest. */
function treePower(k: number, now: number, last = false) {
  const t = now - treeOutageAt
  if (t < 0 || t > OUTAGE_DARK + OUTAGE_RETURN + 1_200) return 1
  if (t < OUTAGE_FLICKER) return seededFrac(Math.floor(t / 70) * 3.7 + (k % 3) * 1.3) > 0.45 ? 1 : 0.06
  const back = OUTAGE_DARK + (last ? OUTAGE_RETURN + 400 : seededFrac(k * 5.3 + 0.7) * OUTAGE_RETURN)
  if (t < back) return 0.03
  // A little stutter as each one catches.
  const since = t - back
  if (since < 240) return seededFrac(Math.floor(since / 60) * 2.9 + k) > 0.4 ? 1 : 0.2
  return 1
}
let treeBulbs: TreeBulb[] | null = null

function treeLayout(): TreeBulb[] {
  if (treeBulbs) return treeBulbs
  const bulbs: TreeBulb[] = []
  // Garlands draped across a cone: each row wider than the one above it,
  // sagging a little in the middle.
  const rows = 5
  let n = 0
  for (let row = 0; row < rows; row++) {
    const f = (row + 1) / rows
    const count = row + 2
    for (let k = 0; k < count; k++) {
      const across = (k / (count - 1) - 0.5) * f * 0.86
      const sag = (1 - Math.pow(across / (f * 0.43 || 1), 2)) * 0.045
      const jitter = (seededFrac(n * 3.9 + 1.7) - 0.5) * 0.03
      bulbs.push({ dx: across + jitter, dy: 0.08 + f * 0.82 + sag - (k % 2) * 0.02, rgb: BULBS[n % 4], phase: seededFrac(n * 7.31 + 2.2) * Math.PI * 2 })
      n++
    }
  }
  treeBulbs = bulbs
  return bulbs
}

export function drawShoreTree(ctx: CanvasRenderingContext2D, width: number, height: number, chop: number, ice: number, now: number) {
  // It stands on its own in the shore woods east of the cabin, in front of
  // the railway (the train passes behind these trees, never in front of it).
  const scale = cabinSpot(width, height).size
  const treeHeight = scale * 2.1
  const baseX = Math.round(width * 0.87)
  const baseY = nearGroundY(baseX, width, height) + 1
  const topY = baseY - treeHeight
  const treeWidth = treeHeight * 0.68
  const lakeTop = lakeTopY(width, height)
  const seconds = now / 1000
  const dot = Math.max(0.8, scale * 0.075)
  ctx.save()
  // The tree's shape, black on black: it only hides what's behind it.
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.moveTo(baseX, topY)
  ctx.lineTo(baseX + treeWidth / 2, baseY - treeHeight * 0.06)
  ctx.lineTo(baseX - treeWidth / 2, baseY - treeHeight * 0.06)
  ctx.closePath()
  ctx.fill()
  ctx.globalCompositeOperation = 'lighter'
  treeLayout().forEach((bulb, k) => {
    const x = baseX + bulb.dx * treeWidth
    const y = topY + bulb.dy * treeHeight
    // Each light breathes on its own slow cycle.
    const level = 0.5 + 0.5 * Math.sin(seconds * 0.7 + bulb.phase)
    const glow = (0.4 + level * 0.6) * treePower(k, now)
    if (glow < 0.02) return
    const r = dot * 3.2
    const halo = ctx.createRadialGradient(x, y, 0, x, y, r)
    halo.addColorStop(0, `rgba(${bulb.rgb}, ${(0.14 * glow).toFixed(3)})`)
    halo.addColorStop(1, `rgba(${bulb.rgb}, 0)`)
    ctx.fillStyle = halo
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
    ctx.fillStyle = `rgba(${bulb.rgb}, ${(0.85 * glow).toFixed(3)})`
    ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot)
    // A speck of each colour on the water.
    const mirrorY = lakeTop + (lakeTop - y) * 0.9
    const wobble = Math.sin(seconds * 1.2 + x * 0.3) * 1.1 * (1 - ice * 0.8) * (1 + chop)
    ctx.fillStyle = `rgba(${bulb.rgb}, ${(0.16 * glow * (1 - chop * 0.6)).toFixed(3)})`
    ctx.fillRect(x - dot + wobble, mirrorY, dot * 2, 1.1 + ice * 1.4)
  })
  // The star on top.
  const shine = (0.85 + 0.15 * Math.sin(seconds * 0.9)) * treePower(99, now, true)
  const starR = dot * 5
  const star = ctx.createRadialGradient(baseX, topY, 0, baseX, topY, starR)
  star.addColorStop(0, `rgba(255, 226, 150, ${(0.3 * shine).toFixed(3)})`)
  star.addColorStop(1, 'rgba(255, 226, 150, 0)')
  ctx.fillStyle = star
  ctx.fillRect(baseX - starR, topY - starR, starR * 2, starR * 2)
  ctx.fillStyle = `rgba(255, 236, 180, ${(0.95 * shine).toFixed(3)})`
  ctx.beginPath()
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5
    const rr = k % 2 === 0 ? dot * 1.5 : dot * 0.6
    ctx.lineTo(baseX + Math.cos(a) * rr, topY + Math.sin(a) * rr)
  }
  ctx.closePath()
  ctx.fill()
  const starMirror = lakeTop + (lakeTop - topY) * 0.9
  ctx.fillStyle = `rgba(255, 226, 150, ${(0.2 * shine * (1 - chop * 0.6)).toFixed(3)})`
  ctx.fillRect(baseX - dot * 1.4, starMirror, dot * 2.8, 1.2 + ice * 1.4)
  ctx.restore()
}

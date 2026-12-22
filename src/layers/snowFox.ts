import { clamp01, smoothStep } from '../world/distantLandscape'
import { pitchWorld, pooledSurfaceYAtIndex, snowSurfaceYAtIndex, worldIndexAt } from '../world/worldState'

/**
 * The fox and the something under the snow. Snow only: the fox is just a dark
 * shape, so it can only be seen where the moonlit face of a deep bank is behind
 * it. A little mound tunnels along under the snow; the fox hears it, pounces,
 * lands head first and gets stuck. The mound comes up behind it and leaves.
 */
export const SNOW_FOX_DURATION = 27_000

type Stage = { x: number; depth: number }

/** The middle of the deepest bank, or null when no bank is deep enough to see a fox against. */
export function findFoxStage(width: number): Stage | null {
  const reach = Math.max(4, Math.round(42 / 6))
  let best: Stage | null = null
  for (let x = width * 0.1; x <= width * 0.9; x += 6) {
    const middle = worldIndexAt(x, width)
    let shallowest = Number.POSITIVE_INFINITY
    for (let i = middle - reach; i <= middle + reach; i++) shallowest = Math.min(shallowest, pitchWorld.drifts[i] ?? 0)
    if (shallowest >= 14 && (!best || shallowest > best.depth)) best = { x, depth: shallowest }
  }
  return best
}

const ramp = (t: number, from: number, to: number) => smoothStep(clamp01((t - from) / (to - from)))
const linear = (t: number, from: number, to: number) => clamp01((t - from) / (to - from))
const mix = (a: number, b: number, k: number) => a + (b - a) * k

type Pose = {
  /** Nose-down turn of the whole body. */
  pitch: number
  head: number
  tail: number
  gait: number
  /** 0 standing still .. 1 trotting. */
  stride: number
  crouch: number
  /** 0 legs under it .. 1 stretched out in the air. */
  leap: number
  earTilt: number
  kick: number
  /** 1 normally; more is a rounder body (all the fur pushed up, stuck). */
  round: number
}

const FUR = 'rgb(7, 6, 7)'

/** Drawn facing right, feet at 0,0, one unit from rump to chest. */
function drawFox(ctx: CanvasRenderingContext2D, pose: Pose) {
  const drop = pose.crouch * 0.17
  const hipY = -0.5 + drop * 0.55
  const chestY = -0.5 + drop * 1.25
  ctx.fillStyle = FUR
  ctx.strokeStyle = FUR
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const leg = (x: number, y: number, phase: number, hind: boolean, far: boolean) => {
    const swing = Math.sin(pose.gait + phase) * 0.17 * pose.stride
    const lift = Math.max(0, Math.cos(pose.gait + phase)) * 0.09 * pose.stride
    let footX = x + swing + (far ? 0.05 : 0)
    let footY = -lift
    footX = mix(footX, x + (hind ? -0.36 : 0.36), pose.leap)
    footY = mix(footY, hind ? -0.26 : -0.2, pose.leap)
    if (hind && pose.kick > 0) {
      footX -= 0.13 + Math.sin(pose.gait * 2.1 + phase) * 0.15 * pose.kick
      footY += Math.cos(pose.gait * 2.1 + phase) * 0.1 * pose.kick
    }
    const kneeX = mix(x, footX, 0.5) + (hind ? -0.055 : 0.03) * (1 + pose.crouch)
    ctx.lineWidth = 0.075
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(kneeX, mix(y, footY, 0.55), footX, footY)
    ctx.stroke()
  }
  leg(-0.34, hipY + 0.06, 0.4, true, true)
  leg(0.36, chestY + 0.06, Math.PI + 0.4, false, true)
  leg(-0.4, hipY + 0.06, Math.PI, true, false)
  leg(0.32, chestY + 0.06, 0, false, false)

  // The tail: as long as the body and thickest past the middle.
  ctx.save()
  ctx.translate(-0.46, hipY - 0.04)
  ctx.rotate(pose.tail)
  ctx.beginPath()
  ctx.moveTo(0.05, -0.04)
  ctx.bezierCurveTo(-0.18, -0.1, -0.5, -0.27, -0.9, -0.03)
  ctx.bezierCurveTo(-0.62, 0.2, -0.24, 0.14, 0.05, 0.06)
  ctx.fill()
  ctx.restore()

  // Body: deep chest, tucked waist.
  ctx.save()
  ctx.translate(0, mix(hipY, chestY, 0.5))
  ctx.scale(1, pose.round)
  ctx.translate(0, -mix(hipY, chestY, 0.5))
  ctx.beginPath()
  ctx.moveTo(-0.5, hipY - 0.02)
  ctx.bezierCurveTo(-0.46, hipY - 0.16, -0.16, hipY - 0.15, 0.08, mix(hipY, chestY, 0.6) - 0.12)
  ctx.bezierCurveTo(0.3, chestY - 0.15, 0.46, chestY - 0.17, 0.52, chestY - 0.03)
  ctx.bezierCurveTo(0.52, chestY + 0.14, 0.36, chestY + 0.18, 0.18, chestY + 0.11)
  ctx.bezierCurveTo(-0.06, hipY + 0.05, -0.2, hipY + 0.06, -0.34, hipY + 0.12)
  ctx.bezierCurveTo(-0.48, hipY + 0.12, -0.53, hipY + 0.07, -0.5, hipY - 0.02)
  ctx.fill()
  ctx.restore()

  // Neck and head, on a pivot at the shoulders.
  ctx.save()
  ctx.translate(0.42, chestY - 0.04)
  ctx.rotate(pose.head)
  ctx.beginPath()
  ctx.moveTo(-0.12, -0.08)
  ctx.quadraticCurveTo(0.06, -0.2, 0.13, -0.3)
  ctx.lineTo(0.3, -0.14)
  ctx.quadraticCurveTo(0.16, 0.04, 0.06, 0.12)
  ctx.fill()
  ctx.translate(0.21, -0.24)
  ctx.rotate(pose.earTilt)
  ctx.beginPath()
  ctx.moveTo(-0.12, 0.02)
  ctx.quadraticCurveTo(-0.1, -0.12, 0.03, -0.12)
  ctx.quadraticCurveTo(0.12, -0.08, 0.33, 0.045)
  ctx.quadraticCurveTo(0.33, 0.085, 0.27, 0.085)
  ctx.quadraticCurveTo(0.08, 0.15, -0.04, 0.12)
  ctx.fill()
  for (const [x, lean] of [[-0.08, -0.05], [0.015, 0]] as const) {
    ctx.beginPath()
    ctx.moveTo(x - 0.05, -0.05)
    ctx.lineTo(x + lean, -0.29)
    ctx.lineTo(x + 0.075, -0.08)
    ctx.fill()
  }
  ctx.restore()
}

/** Where the mound is along the bank (stage units), and how high it stands. */
function moundAt(t: number) {
  // Little scurries with stops between them.
  const steps: Array<[number, number, number]> = [
    [3_600, 4_500, 78], [5_100, 5_700, 60], [7_300, 7_900, 42], [8_900, 9_400, 28],
    [15_000, 15_050, 64], [17_300, 18_000, 86], [18_500, 19_600, 142],
  ]
  let x = 104
  for (const [from, to, target] of steps) if (t >= from) x = mix(x, target, ramp(t, from, to))
  const caught = t > 11_350 && t < 15_000
  const up = caught ? 0 : t < 15_000 ? ramp(t, 3_400, 3_900) : ramp(t, 15_050, 15_600) * (1 - ramp(t, 19_200, 19_700))
  return { x, up }
}

function drawPuff(ctx: CanvasRenderingContext2D, x: number, y: number, age: number, size: number, seed: number, spread = size * 0.5) {
  if (age <= 0 || age >= 1_100) return
  const s = age / 1_000
  for (let i = 0; i < 18; i++) {
    const r = Math.abs(Math.sin(seed + i * 12.9898) * 43758.5453) % 1
    const q = Math.abs(Math.sin(seed + i * 78.233) * 12543.123) % 1
    const angle = -Math.PI * (0.12 + 0.76 * r)
    const speed = size * (0.9 + q * 1.5)
    // Shaken off the whole coat, not thrown up from one spot.
    const px = x + (((i * 0.618) % 1) - 0.5) * spread + Math.cos(angle) * speed * s
    const py = y + Math.sin(angle) * speed * s + size * 1.9 * s * s
  ctx.globalAlpha = Math.min(1, age / 120) * (1 - age / 1_100) * (0.35 + q * 0.4)
    ctx.beginPath()
    ctx.arc(px, py, size * (0.025 + 0.04 * q), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

export function drawSnowFox(ctx: CanvasRenderingContext2D, width: number, height: number, t: number, stage: Stage, dir: 1 | -1) {
  if (t < 0 || t > SNOW_FOX_DURATION) return
  // One stage unit is one pixel beside a 45 px bank.
  // Beside a low bank he's smaller, but never too small to make out.
  const u = Math.max(0.6, Math.min(1.15, stage.depth / 40))
  const size = 25 * u
  const at = (sx: number) => stage.x + dir * sx * u
  const ground = (x: number) => pooledSurfaceYAtIndex(worldIndexAt(x, width), height)
  const crest = (x: number) => snowSurfaceYAtIndex(worldIndexAt(x, width), height)
  /** Up the face of the bank: 0 at its foot, 1 at its crest. */
  const face = (x: number, k: number) => mix(ground(x), crest(x), k)

  // --- The mound, and the soft furrow it leaves ---
  const mound = moundAt(t)
  if (mound.up > 0.01) {
    const x = at(mound.x)
    const y = face(x, 0.4)
    const w = 6.5 * u
    const h = 4.6 * u * mound.up
    ctx.lineCap = 'round'
    for (let k = 1; k <= 14; k++) {
      const past = moundAt(t - k * 110)
      if (past.up < 0.5 || Math.abs(past.x - mound.x) < 1 || Math.abs(past.x - mound.x) > 34) continue
      const px = at(past.x)
      ctx.fillStyle = `rgba(4, 6, 9, ${(0.2 * (1 - k / 15)).toFixed(3)})`
      ctx.beginPath()
      ctx.ellipse(px, face(px, 0.4) + 0.6 * u, 3.2 * u, 1.1 * u, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    // The same snow, pushed up: a lit shoulder that melts into the bank, and a
    // little shade under it. No hard edge, or it looks like a lamp.
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    shade.addColorStop(0, 'rgba(3, 5, 8, .5)')
    shade.addColorStop(1, 'rgba(3, 5, 8, 0)')
    ctx.save()
    ctx.translate(x, y + 1.4 * u)
    ctx.scale(w * 1.5, 2.6 * u * mound.up)
    ctx.fillStyle = shade
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
    const light = ctx.createLinearGradient(0, y - h, 0, y + 0.5 * u)
    light.addColorStop(0, 'rgba(136, 141, 148, .85)')
    light.addColorStop(0.35, 'rgba(100, 104, 110, .6)')
    light.addColorStop(1, 'rgba(70, 74, 80, 0)')
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.moveTo(x - w * 1.5, y + 0.5 * u)
    ctx.bezierCurveTo(x - w * 0.7, y, x - w * 0.6, y - h, x, y - h)
    ctx.bezierCurveTo(x + w * 0.6, y - h, x + w * 0.7, y, x + w * 1.5, y + 0.5 * u)
    ctx.fill()
  }

  // --- The fox ---
  const LISTEN = 6_300
  const CROUCH = 9_500
  const LEAP = 10_600
  const LAND = 11_350
  const FREE = 14_500
  const SHAKE = 15_200
  const SNEEZE = 16_150
  const LOOK = 16_600
  const NOTICE = 19_000
  const LEAVE = 20_000
  const pose: Pose = { pitch: 0, head: 0, tail: -0.12, gait: 0, stride: 0, crouch: 0, leap: 0, earTilt: 0, kick: 0, round: 1 }
  let sx = -34
  let rise = 0.02
  const facing = dir
  let buried = false

  if (t < LISTEN) {
    const k = linear(t, 0, LISTEN)
    const slowed = 1 - Math.pow(1 - k, 1.25)
    sx = mix(-210, -34, slowed)
    pose.stride = 1 - ramp(t, LISTEN - 600, LISTEN)
    pose.gait = (sx + 210) * 0.2
    pose.head = 0.16
    pose.tail = -0.06 + Math.sin(pose.gait) * 0.05
  } else if (t < CROUCH) {
    // Stock still, head going from side to side: where is it?
    pose.head = 0.22 + ramp(t, LISTEN, LISTEN + 500) * 0.16
    pose.earTilt = Math.sin(linear(t, LISTEN + 500, CROUCH) * Math.PI * 3) * 0.34
    pose.tail = 0.02
  } else if (t < LEAP) {
    pose.crouch = ramp(t, CROUCH, CROUCH + 450)
    pose.head = 0.3
    pose.tail = 0.1 + Math.sin(t * 0.03) * 0.1 * pose.crouch
    sx += Math.sin(t * 0.034) * 0.7 * pose.crouch
  } else if (t < LAND) {
    const k = linear(t, LEAP, LAND)
    sx = mix(-34, 17, k)
    rise = mix(0.02, 0.36, k) + Math.sin(k * Math.PI) * 0.34
    pose.leap = Math.sin(Math.min(1, k * 1.5) * Math.PI / 2)
    pose.pitch = mix(-0.62, 1.12, smoothStep(k))
    pose.head = mix(-0.05, 0.5, k)
    pose.tail = mix(0.1, -0.5, k)
  } else if (t < FREE) {
    // Head first, up to the shoulders. The back half has opinions about it.
    buried = true
    const tug = ramp(t, 13_300, FREE)
    sx = 20
    rise = 0.4
    pose.pitch = 1.16 + Math.sin(t * 0.021) * 0.05 * (0.4 + tug)
    pose.head = 0.75
    pose.round = 1.4
    pose.kick = ramp(t, LAND + 700, LAND + 1_100)
    pose.gait = t * 0.0085
    pose.tail = -0.35 + Math.sin(t * 0.011) * 0.42
  } else {
    const out = linear(t, FREE, FREE + 420)
    sx = mix(16, -2, smoothStep(out))
    rise = mix(0.36, 0.05, out) + Math.sin(out * Math.PI) * 0.12
    pose.pitch = mix(0.7, 0, smoothStep(out))
    pose.tail = mix(-0.5, 0.12, out)
    pose.head = 0.05
    if (t >= SHAKE && t < SNEEZE - 100) {
      const shake = Math.sin((t - SHAKE) * 0.055) * (1 - linear(t, SHAKE, SNEEZE - 100))
      sx += shake * 1.3
      pose.head += shake * 0.22
      pose.tail += Math.sin((t - SHAKE) * 0.055 - 1.2) * 0.35 * (1 - linear(t, SHAKE, SNEEZE - 100))
    }
    // One tiny sneeze: up, and down.
    if (t >= SNEEZE - 250 && t < LOOK) pose.head += -0.22 * ramp(t, SNEEZE - 250, SNEEZE - 40) + 0.55 * ramp(t, SNEEZE - 20, SNEEZE + 60) - 0.33 * ramp(t, SNEEZE + 130, LOOK)
    if (t >= NOTICE) {
      pose.head = mix(0.05, -0.12, ramp(t, NOTICE, NOTICE + 160))
      pose.tail = mix(0.12, -0.3, ramp(t, NOTICE, NOTICE + 200))
    }
    if (t >= LEAVE) {
      const k = linear(t, LEAVE, SNOW_FOX_DURATION)
      sx = mix(-2, 235, Math.pow(k, 1.12))
      pose.stride = ramp(t, LEAVE, LEAVE + 400)
      pose.gait = (sx + 2) * 0.2
      pose.head = 0.12
      pose.tail = -0.08 + Math.sin(pose.gait) * 0.05
    }
  }

  const x = at(sx)
  const y = face(x, rise)
  if (t >= LAND && t < LEAVE + 4_000) {
    const hx = at(20)
    ctx.fillStyle = `rgba(4, 6, 9, ${(0.6 * (1 - ramp(t, LEAVE, LEAVE + 4_000))).toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(hx, face(hx, 0.4), 6.5 * u, 1.9 * u, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.save()
  ctx.globalAlpha = Math.min(ramp(t, 0, 900), 1 - ramp(t, SNOW_FOX_DURATION - 1_100, SNOW_FOX_DURATION))
  if (buried) {
    ctx.beginPath()
    ctx.rect(x - size * 3, y - size * 4, size * 6, size * 4)
    ctx.clip()
  }
  ctx.translate(x, y)
  ctx.scale(facing * size, size)
  if (pose.pitch !== 0) {
    // Turn about the middle in the air, about the shoulders once stuck.
    const px = buried ? 0.42 : 0
    const py = buried ? -0.5 : -0.42
    if (buried) ctx.translate(-0.42, 0.62)
    ctx.translate(px, py)
    ctx.rotate(pose.pitch)
    ctx.translate(-px, -py)
  }
  drawFox(ctx, pose)
  ctx.restore()

  ctx.fillStyle = 'rgb(214, 222, 229)'
  // Snow thrown up going in and coming out.
  drawPuff(ctx, at(20), face(at(20), 0.4), t - LAND, size, 3.1)
  drawPuff(ctx, at(18), face(at(18), 0.42), t - FREE, size * 0.8, 8.4)
  drawPuff(ctx, at(23), face(at(23), 0.05) - size * 0.62, t - SNEEZE, size * 0.3, 2.2)
  drawPuff(ctx, at(3), face(at(3), 0.05) - size * 0.55, t - SHAKE - 120, size * 0.6, 5.7, size * 1.1)

  // A look at you.
  const headX = x + facing * size * 0.66
  const headY = y - size * 0.8
  const look = ramp(t, LOOK + 150, LOOK + 500) * (1 - ramp(t, NOTICE - 120, NOTICE))
  if (look > 0) {
    const blink = t > 17_500 && t < 17_640 ? 0.1 : t > 17_860 && t < 17_980 ? 0.1 : 1
    ctx.globalAlpha = look * 0.85
    ctx.fillStyle = 'rgb(222, 176, 96)'
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(headX - facing * size * 0.03 + side * size * 0.055, headY - size * 0.02, size * 0.028, size * 0.03 * blink, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
}

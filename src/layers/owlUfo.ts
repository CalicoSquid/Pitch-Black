import { lakeTopY, owlPerch, seededFrac } from '../world/distantLandscape'
import { drawOwlEyes, owlBlinkOpen, owlEyeLift } from './owlEyes'
import { owlReacts } from './owlMind'

/**
 * The owl abduction. The owl sits on the oak as in any sighting and hoots.
 * A dark craft slides in, overshoots, banks and settles over the branch,
 * rim lights chasing round it. The owl cannot look at anything else. A
 * shimmering beam comes down, lighting the branch and the water below; the
 * owl goes up it wide-eyed, blinking, slowly turning round, and is gone.
 * The craft leaves. A moment later it is back, drops the owl on its branch
 * and leaves again. The owl, dazed, now has three eyes. They blink out of
 * step, the middle one on its own; then the middle one closes and stays
 * shut, and the owl fades as any owl does.
 */

export const OWL_UFO_MS = 21_600

const ARRIVE_AT = 6_850
const ARRIVE_MS = 2_400
const LIFT_AT = 9_150
const LIFT_MS = 2_450
const ZIP_AT = 12_000
const ZIP_MS = 1_550
const RETURN_AT = 14_900
const RETURN_MS = 750
const DROP_AT = 15_650
const DROP_MS = 800
const LEAVE_AT = 16_800
const LEAVE_MS = 1_300
const THIRD_SHUT_AT = 19_700
const FADE_AT = 20_500

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

function smoothStep(value: number) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

/** Ease out with a little overshoot: it slides past and comes back. */
function easeOutBack(value: number) {
  const t = clamp01(value) - 1
  const c = 1.25
  return 1 + (c + 1) * t * t * t + c * t * t
}

export function drawOwlUfo(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number, id: number) {
  if (elapsed < 0 || elapsed > OWL_UFO_MS) return
  const t = elapsed

  // The craft comes for the owl on its branch.
  const perch = owlPerch(width, height)
  const leftSide = perch.x < width / 2
  const perchX = perch.x
  const terrainY = perch.y
  const baseY = perch.y - owlEyeLift(perch.size)
  const scale = Math.max(0.72, Math.min(1.22, width / 1100))

  const hoverX = Math.max(width * 0.1, Math.min(width * 0.9, perchX + (leftSide ? width * 0.018 : -width * 0.018)))
  const hoverY = Math.max(height * 0.13, Math.min(height * 0.43, baseY - Math.max(88, height * 0.19)))
  const entryX = leftSide ? -width * 0.08 : width * 1.08
  const entryY = height * (0.14 + seededFrac(id * 31.1 + 9.7) * 0.12)
  const exitDirection = leftSide ? -1 : 1

  const saucerAt = (time: number) => {
    const drift = Math.sin((time - 7_800) * 0.00145 + id * 0.17) * Math.min(2.6, height * 0.004)
    let x: number
    let y: number
    let away: number
    if (time < RETURN_AT - 200) {
      const a = easeOutBack((time - ARRIVE_AT) / ARRIVE_MS)
      x = entryX + (hoverX - entryX) * a
      y = entryY + (hoverY - entryY) * a + drift
      away = smoothStep((time - ZIP_AT) / ZIP_MS)
    } else {
      // Back the way it went, for the return.
      const fromX = hoverX + exitDirection * width * 0.9
      const fromY = hoverY - height * 0.6
      const r = easeOutBack((time - RETURN_AT) / RETURN_MS)
      x = fromX + (hoverX - fromX) * r
      y = fromY + (hoverY - fromY) * r + drift
      away = smoothStep((time - LEAVE_AT) / LEAVE_MS)
    }
    x += exitDirection * width * 0.9 * away * away
    y -= height * 0.6 * away * away
    return { x, y, away }
  }

  const saucer = saucerAt(t)
  const before = saucerAt(t - 50)
  // It banks into its motion, and levels as it settles.
  const speed = (saucer.x - before.x) / 50
  const tilt = Math.max(-0.32, Math.min(0.32, speed / (width * 0.0011) * 0.3))
    + Math.sin(t * 0.0011) * 0.012

  const firstVisit = t < RETURN_AT - 200
  const saucerAlpha = firstVisit
    ? smoothStep((t - 6_650) / 850) * (1 - smoothStep((t - 13_050) / 850))
    : smoothStep((t - (RETURN_AT - 150)) / 250) * (1 - smoothStep((t - (LEAVE_AT + 700)) / 600))

  const beamOne = smoothStep((t - 8_850) / 650) * (1 - smoothStep((t - 11_520) / 520)) * (firstVisit ? 1 - saucer.away : 0)
  const beamTwo = firstVisit ? 0 : smoothStep((t - 15_500) / 300) * (1 - smoothStep((t - 16_450) / 350))
  const beam = Math.max(beamOne, beamTwo)

  // Where the owl is: lifted into the craft, then dropped back on the branch.
  const underX = saucer.x
  const underY = saucer.y + Math.max(14, height * 0.028)
  let owlX = perchX
  let owlY = baseY
  let rise = 0
  let owlPresence = 0
  if (firstVisit) {
    rise = smoothStep((t - LIFT_AT) / LIFT_MS)
    owlX = perchX + (underX - perchX) * rise * 0.92
    owlY = baseY + (underY - baseY) * rise
    owlPresence = smoothStep(t / 1_050) * (1 - smoothStep((t - 11_450) / 300))
  } else if (t >= DROP_AT - 80) {
    const drop = smoothStep((t - DROP_AT) / DROP_MS)
    rise = 1 - drop
    owlX = underX + (perchX - underX) * drop
    owlY = underY + (baseY - underY) * drop
    owlPresence = smoothStep((t - (DROP_AT - 80)) / 250) * (1 - smoothStep((t - FADE_AT) / 1_000))
  }

  if (beam > 0.001) {
    const bottomY = beamOne > 0
      ? Math.min(terrainY + 2, owlY + Math.max(24, height * 0.055))
      : terrainY + 2
    const bottomX = beamOne > 0 ? owlX : perchX
    drawBeam(ctx, width, height, saucer.x, saucer.y + Math.max(4, height * 0.006), bottomX, bottomY, beam * saucerAlpha, scale, t, id)
  }

  if (owlPresence > 0.001) {
    const perspective = 1 - rise * 0.44
    const spacing = Math.max(9.5, Math.min(15.5, width * 0.0105)) * perspective
    const rx = Math.max(1.8, Math.min(2.8, width * 0.002)) * perspective
    const breath = 0.91 + Math.sin(t * 0.0021 + id * 0.37) * 0.09
    const alpha = owlPresence * breath
    if (firstVisit) {
      const leftOpen = Math.max(0.025, owlBlinkOpen(t, 2_920, 175) * owlBlinkOpen(t, 4_410, 190))
      const rightOpen = Math.max(0.025, owlBlinkOpen(t, 2_965, 168) * owlBlinkOpen(t, 4_355, 184))
      // Once the craft is in sight the owl cannot look at anything else.
      const eyes = owlReacts({
        key: `owl-ufo-${id}`,
        id,
        elapsed: t,
        width,
        height,
        eyes: { x: owlX, y: owlY, spacing, rx, alpha, openLeft: leftOpen, openRight: rightOpen },
        focus: saucerAlpha > 0.25 ? { x: saucer.x, y: saucer.y } : null,
        quirks: false,
      })
      // In the beam: wide eyes, blinking hard, turned slowly round once
      // (away from us, and back) on the way up.
      const alarm = Math.max(eyes.wide ?? 0, beamOne)
      const lifting = rise > 0.04 && rise < 0.995
      const flutter = lifting ? 0.62 + 0.38 * Math.abs(Math.cos(t * 0.011)) : 1
      const round = clamp01((t - 9_900) / 1_500)
      const spin = round > 0 && round < 1 ? ((smoothStep(round) * 2 + 1) % 2) - 1 : eyes.turn ?? 0
      drawOwlEyes(ctx, {
        ...eyes,
        openLeft: eyes.openLeft * flutter,
        openRight: eyes.openRight * (lifting ? 0.62 + 0.38 * Math.abs(Math.cos(t * 0.011 + 0.7)) : 1),
        wide: alarm,
        pupil: 0.2 + alarm * 0.8,
        turn: spin,
      })
    } else {
      // Back, dazed, with an extra eye. The head swings as it comes down,
      // wobbles a while after, and the three eyes do not agree on blinking.
      const drop = smoothStep((t - DROP_AT) / DROP_MS)
      const landed = smoothStep((t - (DROP_AT + DROP_MS)) / 300)
      const swing = Math.sin((t - DROP_AT) * 0.012) * 0.85 * (1 - drop)
      const wobble = Math.sin(t * 0.0035 + 0.6) * 0.14 * landed * (1 - smoothStep((t - 17_000) / 2_600))
      const wide = 1 - smoothStep((t - 16_350) / 900) * 0.72
      const third = owlBlinkOpen(t, 18_050, 150)
        * owlBlinkOpen(t, 18_520, 150)
        * owlBlinkOpen(t, 19_120, 170)
        * (1 - smoothStep((t - THIRD_SHUT_AT) / 700))
      drawOwlEyes(ctx, {
        x: owlX + wobble * spacing * 0.4,
        y: owlY,
        spacing,
        rx,
        alpha,
        openLeft: owlBlinkOpen(t, 17_250, 170) * owlBlinkOpen(t, 19_120, 170) * owlBlinkOpen(t, 20_250, 180),
        openRight: owlBlinkOpen(t, 17_540, 170) * owlBlinkOpen(t, 19_120, 170) * owlBlinkOpen(t, 20_300, 180),
        third: Math.max(0.0001, third),
        wide,
        pupil: 0.2 + wide * 0.6,
        lookX: Math.sin(t * 0.0021) * 0.5,
        lookY: Math.cos(t * 0.0017) * 0.3,
        turn: swing + wobble,
      })
    }
  }

  if (saucerAlpha > 0.001) drawSaucer(ctx, saucer.x, saucer.y, tilt, saucerAlpha, scale, t, beam)
}

/**
 * Mostly black, found by its light: a cold rim, a faint dome, and a ring of
 * small lights chasing round its edge.
 */
function drawSaucer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilt: number,
  alpha: number,
  scale: number,
  t: number,
  beam: number,
) {
  const w = 38 * scale
  const h = 9 * scale
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(tilt)

  // The underside glows while the beam is on.
  if (beam > 0.01) {
    const under = ctx.createRadialGradient(0, h * 0.45, 0, 0, h * 0.45, w * 0.55)
    under.addColorStop(0, `rgba(178,228,236,${0.3 * beam * alpha})`)
    under.addColorStop(1, 'rgba(150,210,224,0)')
    ctx.globalCompositeOperation = 'screen'
    ctx.fillStyle = under
    ctx.beginPath()
    ctx.ellipse(0, h * 0.45, w * 0.55, h * 1.1, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
  }

  // Dome, behind the hull's top edge, with a faint light inside.
  const pulse = 0.75 + 0.25 * Math.sin(t * 0.0026)
  const domeGlow = ctx.createRadialGradient(0, -h * 0.35, 0, 0, -h * 0.35, w * 0.24)
  domeGlow.addColorStop(0, `rgba(118,196,186,${0.34 * pulse * alpha})`)
  domeGlow.addColorStop(0.7, `rgba(40,70,72,${0.5 * alpha})`)
  domeGlow.addColorStop(1, `rgba(12,18,22,${0.9 * alpha})`)
  ctx.fillStyle = domeGlow
  ctx.beginPath()
  ctx.ellipse(0, -h * 0.2, w * 0.21, h * 0.82, 0, Math.PI, Math.PI * 2)
  ctx.fill()

  // The hull: dark, a touch lighter on top where the sky catches it.
  const hull = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.5)
  hull.addColorStop(0, `rgba(30,38,46,${0.96 * alpha})`)
  hull.addColorStop(0.5, `rgba(10,13,17,${0.96 * alpha})`)
  hull.addColorStop(1, `rgba(4,6,8,${0.96 * alpha})`)
  ctx.fillStyle = hull
  ctx.beginPath()
  ctx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2)
  ctx.fill()

  // A cold rim along the top edge.
  ctx.strokeStyle = `rgba(176,206,220,${0.34 * alpha})`
  ctx.lineWidth = 0.7
  ctx.beginPath()
  ctx.ellipse(0, 0, w * 0.5, h * 0.5, 0, Math.PI * 1.06, Math.PI * 1.94)
  ctx.stroke()

  // Lights chasing round the front of the rim.
  ctx.globalCompositeOperation = 'screen'
  const count = 9
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) / count
    const angle = Math.PI * (0.06 + along * 0.88)
    const lx = Math.cos(angle) * w * 0.47
    const ly = Math.sin(angle) * h * 0.36
    const chase = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * 2 * (along * 1.5 - t * 0.0011)), 5)
    const level = (0.16 + 0.84 * chase) * alpha
    const warm = i % 3 === 1
    const rgb = warm ? '255,206,150' : '196,236,248'
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 3.4 * scale)
    glow.addColorStop(0, `rgba(${rgb},${0.38 * level})`)
    glow.addColorStop(1, `rgba(${rgb},0)`)
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(lx, ly, 3.4 * scale, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = `rgba(${rgb},${0.9 * level})`
    ctx.beginPath()
    ctx.arc(lx, ly, Math.max(0.5, 0.62 * scale), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/**
 * The beam: a pale cone that shimmers, with motes drifting up it, a pool of
 * light where it lands and a trembling column on the water below.
 */
function drawBeam(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  topX: number,
  topY: number,
  bottomX: number,
  bottomY: number,
  strength: number,
  scale: number,
  t: number,
  id: number,
) {
  if (bottomY <= topY + 4) return
  const topHalf = Math.max(4.5, width * 0.004)
  const bottomHalf = Math.max(14, width * 0.017)
  const span = bottomY - topY
  const edge = (fraction: number, side: -1 | 1) => {
    const cx = topX + (bottomX - topX) * fraction
    return cx + side * (topHalf + (bottomHalf - topHalf) * fraction)
  }

  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  ctx.beginPath()
  ctx.moveTo(edge(0, -1), topY)
  ctx.lineTo(edge(0, 1), topY)
  ctx.lineTo(edge(1, 1), bottomY)
  ctx.lineTo(edge(1, -1), bottomY)
  ctx.closePath()
  ctx.save()
  ctx.clip()

  const body = ctx.createLinearGradient(0, topY, 0, bottomY)
  body.addColorStop(0, `rgba(184,226,236,${0.13 * strength})`)
  body.addColorStop(0.6, `rgba(160,208,224,${0.07 * strength})`)
  body.addColorStop(1, `rgba(150,200,216,${0.035 * strength})`)
  ctx.fillStyle = body
  ctx.fillRect(Math.min(edge(0, -1), edge(1, -1)) - 2, topY, bottomHalf * 2 + Math.abs(bottomX - topX) + 4, span)

  // Shimmering bands down the cone.
  ctx.lineWidth = Math.max(1, 1.3 * scale)
  for (let i = 0; i < 5; i++) {
    const across = (i + 0.5) / 5 + Math.sin(t * 0.0021 + i * 1.9) * 0.06
    const level = 0.045 * strength * (0.45 + 0.55 * Math.sin(t * 0.0068 + i * 1.7) ** 2)
    ctx.strokeStyle = `rgba(206,240,246,${level})`
    ctx.beginPath()
    ctx.moveTo(edge(0, -1) + (edge(0, 1) - edge(0, -1)) * across, topY)
    ctx.lineTo(edge(1, -1) + (edge(1, 1) - edge(1, -1)) * across, bottomY)
    ctx.stroke()
  }

  // Motes drifting up.
  for (let i = 0; i < 16; i++) {
    const seed = id * 13.7 + i * 5.3
    const phase = (t * 0.00032 * (0.7 + seededFrac(seed) * 0.6) + seededFrac(seed + 1)) % 1
    const fraction = 1 - phase
    const across = seededFrac(seed + 2)
    const mx = edge(fraction, -1) + (edge(fraction, 1) - edge(fraction, -1)) * across
    const my = topY + span * fraction
    ctx.fillStyle = `rgba(226,246,250,${0.55 * strength * Math.sin(Math.PI * phase)})`
    ctx.beginPath()
    ctx.arc(mx, my, Math.max(0.45, 0.6 * scale), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // Where it lands: a pool of pale light on the branch.
  const pool = ctx.createRadialGradient(bottomX, bottomY, 0, bottomX, bottomY, bottomHalf * 1.5)
  pool.addColorStop(0, `rgba(184,226,236,${0.12 * strength})`)
  pool.addColorStop(0.5, `rgba(170,216,230,${0.05 * strength})`)
  pool.addColorStop(1, 'rgba(160,210,224,0)')
  ctx.fillStyle = pool
  ctx.beginPath()
  ctx.ellipse(bottomX, bottomY, bottomHalf * 1.5, bottomHalf * 0.45, 0, 0, Math.PI * 2)
  ctx.fill()

  // And a trembling column of it on the water below.
  const lakeTop = lakeTopY(width, height)
  if (lakeTop > bottomY) {
    const depth = Math.min(height * 0.07, height - lakeTop)
    for (let i = 0; i < 7; i++) {
      const f = (i + 0.5) / 7
      const y = lakeTop + 2 + depth * f
      const half = bottomHalf * (0.9 - f * 0.5) * (0.6 + 0.4 * Math.sin(t * 0.009 + i * 2.3) ** 2)
      const dx = Math.sin(t * 0.004 + i * 1.3) * 2.2 * scale
      ctx.fillStyle = `rgba(178,222,234,${0.09 * strength * (1 - f * 0.7)})`
      ctx.fillRect(bottomX + dx - half, y, half * 2, Math.max(0.8, 1.1 * scale))
    }
  }
  ctx.restore()
}

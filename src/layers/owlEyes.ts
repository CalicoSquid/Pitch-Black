/**
 * The owl's eyes, shared by every owl event (the sighting on the oak, the
 * owl army, the abduction). Only the eyes ever show. From across the lake
 * they are two warm lights; up close each has a small dark pupil. Lids come
 * down from the top (a blink, a squint), surprise opens them wide and round
 * with big pupils, and the head can turn: the eyes slide round it and vanish
 * one after the other.
 */

export type OwlEyes = {
  /** Centre between the eyes, screen px. */
  x: number
  y: number
  /** Distance between the eyes when facing us. */
  spacing: number
  /** Horizontal radius of one eye. */
  rx: number
  alpha: number
  /** Lid openness per eye: 1 open, 0 shut. */
  openLeft: number
  openRight: number
  /** 0 calm almond, 1 wide and round (surprise). */
  wide?: number
  /** Gaze, each -1..1 (right, down are positive). */
  lookX?: number
  lookY?: number
  /** Head turn, -1..1: past about ±0.45 the far eye is gone; ±1 faces away. */
  turn?: number
  /** Pupil size, 0 a pinprick .. 1 fully dilated. */
  pupil?: number
  /** A third eye between the two, a little higher (what the saucer gave
   * back): its lid openness, 0 or absent for none. */
  third?: number
}

const EYE_ANGLE = 0.62 // radians from the face's centre line to each eye

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

function smoothStep(value: number) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

function clampUnit(value: number | undefined) {
  return Math.max(-1, Math.min(1, value ?? 0))
}

export function drawOwlEyes(ctx: CanvasRenderingContext2D, eyes: OwlEyes) {
  if (eyes.alpha < 0.003) return
  const wide = clamp01(eyes.wide ?? 0)
  const lookX = clampUnit(eyes.lookX)
  const lookY = clampUnit(eyes.lookY)
  const turn = clampUnit(eyes.turn)
  const pupil = clamp01(eyes.pupil ?? 0.2)
  // The eyes sit on a round head: turning swings them round it, and at ±1
  // both have gone round the side.
  const headRadius = eyes.spacing / (2 * Math.sin(EYE_ANGLE))
  const turnAngle = turn * (Math.PI * 0.5 + EYE_ANGLE)

  const eye = (side: -1 | 0 | 1, open: number, bias: number, size = 1, lift = 0) => {
    const angle = side * EYE_ANGLE + turnAngle
    const facing = Math.cos(angle)
    if (facing <= 0.02) return
    const x = eyes.x + headRadius * Math.sin(angle)
    const squash = Math.pow(facing, 0.8)
    const rx = eyes.rx * size * (1 + bias) * (1 + wide * 0.16) * squash
    const ry = eyes.rx * size * (0.67 + wide * 0.3)
    const alpha = eyes.alpha * clamp01(facing * 3)
    drawEye(ctx, x, eyes.y - lift, rx, ry, alpha, open, lookX, lookY, pupil, wide)
  }

  eye(-1, clamp01(eyes.openLeft), -0.035)
  if (eyes.third && eyes.third > 0) eye(0, clamp01(eyes.third), 0, 0.86, eyes.spacing * 0.2)
  eye(1, clamp01(eyes.openRight), 0.025)
}

function drawEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  alpha: number,
  open: number,
  lookX: number,
  lookY: number,
  pupil: number,
  wide: number,
) {
  if (open < 0.04) return
  ctx.save()
  // The glow dims as the lid closes, and flares when the eyes go wide.
  const glowRadius = 5.2 + rx * 1.6 + wide * 2.5
  const glow = ctx.createRadialGradient(x, y, 0, x, y, glowRadius)
  glow.addColorStop(0, `rgba(232,190,92,${(0.17 + wide * 0.1) * alpha * open})`)
  glow.addColorStop(0.38, `rgba(197,146,63,${0.075 * alpha * open})`)
  glow.addColorStop(1, 'rgba(166,119,51,0)')
  ctx.globalCompositeOperation = 'screen'
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(x, y, glowRadius, 0, Math.PI * 2)
  ctx.fill()

  // The lid: everything above it is hidden.
  ctx.globalCompositeOperation = 'source-over'
  const lidY = y - ry + (1 - open) * ry * 2
  ctx.beginPath()
  ctx.rect(x - rx - 2, lidY, rx * 2 + 4, ry * 2 + 4)
  ctx.clip()

  const iris = ctx.createRadialGradient(x, y - ry * 0.15, 0, x, y, rx)
  iris.addColorStop(0, `rgba(246,200,100,${0.86 * alpha})`)
  iris.addColorStop(0.75, `rgba(224,177,78,${0.8 * alpha})`)
  iris.addColorStop(1, `rgba(186,134,54,${0.74 * alpha})`)
  ctx.fillStyle = iris
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fill()

  // The pupil moves with the gaze but stays inside the eye. Small, it barely
  // dents the warm light; dilated it is bigger, but a bright ring stays
  // round it, or a surprised owl would look darker from across the lake.
  const pr = Math.min(rx, ry) * (0.3 + pupil * 0.2)
  const px = x + lookX * Math.max(0, rx - pr) * 0.8
  const py = y + lookY * Math.max(0, ry - pr) * 0.6
  ctx.fillStyle = `rgba(16,10,4,${(0.62 + pupil * 0.18) * alpha})`
  ctx.beginPath()
  ctx.arc(px, py, pr, 0, Math.PI * 2)
  ctx.fill()

  // One catchlight, fixed to the light rather than the gaze.
  ctx.fillStyle = `rgba(255,234,170,${0.62 * alpha})`
  ctx.beginPath()
  ctx.ellipse(x - rx * 0.3, y - ry * 0.28, Math.max(0.36, rx * 0.2), Math.max(0.3, ry * 0.2), 0, 0, Math.PI * 2)
  ctx.fill()

  // A soft dark rim where the lid sits, so a half-shut eye reads as sleepy.
  if (open < 0.97) {
    ctx.fillStyle = `rgba(20,12,4,${0.55 * alpha})`
    ctx.fillRect(x - rx - 1, lidY, rx * 2 + 2, Math.max(0.35, ry * 0.14))
  }
  ctx.restore()
}

/** How far above the branch the eyes sit, scaled with the tree. */
export function owlEyeLift(treeSize: number) {
  return Math.max(4, treeSize * 0.075)
}

export function owlBlinkOpen(elapsed: number, center: number, halfWidth: number) {
  const distance = Math.abs(elapsed - center)
  if (distance >= halfWidth) return 1
  return smoothStep(distance / halfWidth)
}

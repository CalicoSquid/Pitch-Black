import {
  groundSurfaceYAtIndex,
  standingWaterSurfaceY,
  pitchWorld,
  terrainClearanceLiftAtIndex,
  worldBaseY,
  worldIndexAt,
} from './worldState'

export type TerrainRenderCache = {
  snowDepth: Float64Array
  groundY: Float64Array
  snowBaseY: Float64Array
  snowY: Float64Array
  groundWidth: number
  groundHeight: number
  gridX: Float64Array
  gridWidth: number
  textureX: Float64Array
  textureIndex: Int32Array
  textureFrac: Float64Array
  textureWidth: number
  textureStep: number
  gradient: CanvasGradient | null
  gradientHeight: number
}

export function createTerrainRenderCache(): TerrainRenderCache {
  return {
    snowDepth: new Float64Array(0),
    groundY: new Float64Array(0),
    snowBaseY: new Float64Array(0),
    snowY: new Float64Array(0),
    groundWidth: -1,
    groundHeight: -1,
    gridX: new Float64Array(0),
    gridWidth: -1,
    textureX: new Float64Array(0),
    textureIndex: new Int32Array(0),
    textureFrac: new Float64Array(0),
    textureWidth: -1,
    textureStep: -1,
    gradient: null,
    gradientHeight: -1,
  }
}

export function invalidateTerrainRenderCache(cache: TerrainRenderCache) {
  cache.gradient = null
  cache.gradientHeight = -1
  cache.groundWidth = -1
  cache.groundHeight = -1
  cache.gridWidth = -1
  cache.textureWidth = -1
  cache.textureStep = -1
}

export function drawFrozenSkin(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  light = 1,
  groundYCache?: Float64Array,
) {
  const ice = pitchWorld.ice
  if (ice.length < 3) return

  let hasVisibleIce = false
  for (let i = 1; i < ice.length - 1; i++) {
    if (ice[i] > 0.025) {
      hasVisibleIce = true
      break
    }
  }
  if (!hasVisibleIce) return

  const waterY = standingWaterSurfaceY(height)
  if (!Number.isFinite(waterY)) return

  const brightness = Math.max(0.18, light)
  const stepX = 6

  // Ice remains one perfectly level plane. Heat thaws the material over time;
  // it never punches a local geometric hole through the surface.
  for (let i = 1; i < ice.length; i++) {
    const x1 = Math.min(width, (i - 1) * stepX)
    const x2 = Math.min(width, i * stepX)
    if (x2 <= x1) continue

    const localSnow = (pitchWorld.drifts[i - 1] + pitchWorld.drifts[i]) * 0.5
    const burial = Math.max(0, Math.min(1, 1 - Math.max(0, localSnow - 0.9) / 7.5))
    const frozen = Math.min(1, (ice[i - 1] + ice[i]) * 0.5) * burial
    if (frozen < 0.025) continue

    const g1 = groundYCache?.[i - 1] ?? groundSurfaceYAtIndex(i - 1, height)
    const g2 = groundYCache?.[i] ?? groundSurfaceYAtIndex(i, height)
    if (g1 <= waterY && g2 <= waterY) continue

    const fillAlpha = Math.min(0.13, (0.024 + frozen * 0.095) * brightness)
    ctx.beginPath()
    ctx.moveTo(x1, waterY)
    ctx.lineTo(x2, waterY)
    ctx.lineTo(x2, Math.max(g2, waterY))
    ctx.lineTo(x1, Math.max(g1, waterY))
    ctx.closePath()
    ctx.fillStyle = `rgba(58, 76, 88, ${fillAlpha})`
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(x1, waterY)
    ctx.lineTo(x2, waterY)
    ctx.strokeStyle = `rgba(192, 216, 228, ${Math.min(0.16, (0.030 + frozen * 0.11) * brightness)})`
    ctx.lineWidth = 0.9
    ctx.stroke()

    if (frozen > 0.44) {
      ctx.beginPath()
      ctx.moveTo(x1, waterY - 0.32)
      ctx.lineTo(x2, waterY - 0.32)
      ctx.strokeStyle = `rgba(228, 238, 244, ${Math.min(0.085, frozen * 0.065 * brightness)})`
      ctx.lineWidth = 0.36
      ctx.stroke()
    }
  }
}

export function drawStandingWater(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  light = 1,
  groundYCache?: Float64Array,
) {
  if (pitchWorld.water.length < 3) return

  const waterY = standingWaterSurfaceY(height)
  if (!Number.isFinite(waterY)) return

  const fillPresence = Math.min(1, pitchWorld.waterLevel * 1.12)
  if (fillPresence < 0.02) return

  const brightness = Math.max(0.18, light)
  const stepX = 6

  // A single shared level remains the visual rule. Local heat is expressed as
  // steam/recession, never as a cutout or crater in the water plane.
  for (let i = 1; i < pitchWorld.water.length; i++) {
    const x1 = Math.min(width, (i - 1) * stepX)
    const x2 = Math.min(width, i * stepX)
    if (x2 <= x1) continue

    const frozen = Math.max(0, Math.min(1, (pitchWorld.ice[i - 1] + pitchWorld.ice[i]) * 0.5))
    const localSnow = (pitchWorld.drifts[i - 1] + pitchWorld.drifts[i]) * 0.5
    const burial = Math.max(0, Math.min(1, 1 - Math.max(0, localSnow - 0.8) / 6.8))
    const liquid = fillPresence * burial * (1 - frozen * 0.88)
    if (liquid < 0.018) continue

    const g1 = groundYCache?.[i - 1] ?? groundSurfaceYAtIndex(i - 1, height)
    const g2 = groundYCache?.[i] ?? groundSurfaceYAtIndex(i, height)
    if (g1 <= waterY && g2 <= waterY) continue

    const fillAlpha = Math.min(0.14, (0.042 + liquid * 0.078) * brightness)
    ctx.beginPath()
    ctx.moveTo(x1, waterY)
    ctx.lineTo(x2, waterY)
    ctx.lineTo(x2, Math.max(g2, waterY))
    ctx.lineTo(x1, Math.max(g1, waterY))
    ctx.closePath()
    ctx.fillStyle = `rgba(38, 56, 69, ${fillAlpha})`
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(x1, waterY)
    ctx.lineTo(x2, waterY)
    ctx.strokeStyle = `rgba(176, 205, 221, ${Math.min(0.14, (0.028 + liquid * 0.058) * brightness)})`
    ctx.lineWidth = 0.72
    ctx.stroke()

    if (liquid > 0.34) {
      ctx.beginPath()
      ctx.moveTo(x1, waterY - 0.22)
      ctx.lineTo(x2, waterY - 0.22)
      ctx.strokeStyle = `rgba(212, 227, 235, ${Math.min(0.065, liquid * 0.048 * brightness)})`
      ctx.lineWidth = 0.34
      ctx.stroke()
    }
  }
}

export function drawTerrain(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  light = 1,
  time = 0,
  wet = 0,
  cache: TerrainRenderCache,
  moonLight = 0.6,
  flash = 0,
) {
  const snow = pitchWorld.drifts
  const ground = pitchWorld.ground
  if (snow.length < 2 || ground.length !== snow.length) return

  if (cache.snowDepth.length !== snow.length) {
    cache.snowDepth = new Float64Array(snow.length)
    cache.groundY = new Float64Array(snow.length)
    cache.snowBaseY = new Float64Array(snow.length)
    cache.snowY = new Float64Array(snow.length)
    cache.groundWidth = -1
    cache.groundHeight = -1
    cache.gridX = new Float64Array(snow.length)
    cache.gridWidth = -1
  }

  if (cache.gridWidth !== width) {
    for (let i = 0; i < cache.gridX.length; i++) cache.gridX[i] = Math.min(width, i * 6)
    cache.gridWidth = width
  }

  const baseY = worldBaseY(height)
  if (cache.groundWidth !== width || cache.groundHeight !== height) {
    for (let i = 0; i < ground.length; i++) {
      cache.groundY[i] = baseY - ground[i] - terrainClearanceLiftAtIndex(i)
    }
    cache.groundWidth = width
    cache.groundHeight = height
  }

  const waterY = standingWaterSurfaceY(height)
  for (let i = 0; i < snow.length; i++) {
    const a = snow[Math.max(0, i - 2)]
    const b = snow[Math.max(0, i - 1)]
    const c = snow[i]
    const d = snow[Math.min(snow.length - 1, i + 1)]
    const e = snow[Math.min(snow.length - 1, i + 2)]
    const base = (a + b * 2 + c * 3 + d * 2 + e) / 9
    const shimmer = Math.sin(time * 0.00022 + i * 0.31) * Math.min(0.32, base * 0.008)
    const depth = Math.max(0, base + shimmer)

    cache.snowDepth[i] = depth
    const snowBaseY = Number.isFinite(waterY) ? Math.min(cache.groundY[i], waterY) : cache.groundY[i]
    cache.snowBaseY[i] = snowBaseY
    cache.snowY[i] = snowBaseY - depth
  }

  const groundY = cache.groundY
  const snowBaseY = cache.snowBaseY
  const snowY = cache.snowY

  // Permanent earth mass. Nearly black by design; it primarily establishes space.
  ctx.beginPath()
  ctx.moveTo(0, groundY[0])
  for (let i = 1; i < ground.length; i++) {
    const x = cache.gridX[i]
    ctx.lineTo(x, groundY[i])
  }
  ctx.lineTo(width, height)
  ctx.lineTo(0, height)
  ctx.closePath()
  ctx.fillStyle = 'rgba(2, 3, 3, 0.22)'
  ctx.fill()

  // Snow is a distinct layer sitting on the permanent terrain.
  let top = Number.POSITIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  let deepest = 0
  for (let i = 0; i < snow.length; i++) {
    if (cache.snowDepth[i] > deepest) deepest = cache.snowDepth[i]
    if (snowY[i] < top) top = snowY[i]
    if (snowBaseY[i] > bottom) bottom = snowBaseY[i]
  }

  const brightness = Math.max(0.08, light)
  // How strongly the moon (or a flash) picks the snow out of the dark.
  const shine = Math.min(1.8, brightness * (0.78 + 0.5 * moonLight) + flash * 1.1)

  ctx.beginPath()
  ctx.moveTo(0, snowY[0])
  for (let i = 1; i < snow.length; i++) {
    const x = cache.gridX[i]
    const prevX = cache.gridX[i - 1]
    const prevY = snowY[i - 1]
    const y = snowY[i]
    ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2)
  }
  for (let i = snow.length - 1; i >= 0; i--) {
    ctx.lineTo(cache.gridX[i], snowBaseY[i])
  }
  ctx.closePath()

  // The body brightens toward the tallest crest, so banks read as banks and
  // the hollows between them stay dim.
  const bodyTop = Math.min(top, bottom - 10)
  // Wet snow is slush: greyer and duller than a dry bank.
  const slush = Math.min(1, Math.max(0, wet)) * 0.55
  const dull = 1 - slush * 0.45
  const tone = (r: number, g: number, b: number) => `${Math.round(r - slush * (r - 176))}, ${Math.round(g - slush * (g - 182))}, ${Math.round(b - slush * (b - 186))}`
  const body = ctx.createLinearGradient(0, bodyTop, 0, bottom + 2)
  body.addColorStop(0, `rgba(${tone(234, 240, 246)}, ${0.25 * shine * dull})`)
  body.addColorStop(0.5, `rgba(${tone(214, 224, 233)}, ${0.14 * shine * dull})`)
  body.addColorStop(1, `rgba(${tone(160, 176, 190)}, ${0.045 * shine * dull})`)
  ctx.fillStyle = body
  ctx.fill()

  if (deepest > 0.8) drawDriftLight(ctx, width, cache, shine, time)

  // Fine snow texture follows the raised snow surface. Its horizontal samples
  // and seeded noise are resize-static, so keep those out of the render hot path.
  const step = Math.max(10, Math.floor(width / 110))
  if (cache.textureWidth !== width || cache.textureStep !== step) {
    const count = Math.max(0, Math.ceil((width - 4) / step))
    cache.textureX = new Float64Array(count)
    cache.textureIndex = new Int32Array(count)
    cache.textureFrac = new Float64Array(count)
    let sample = 0
    for (let x = 4; x < width; x += step) {
      const n = Math.sin(x * 12.9898 + 78.233) * 43758.5453
      const frac = n - Math.floor(n)
      cache.textureX[sample] = x
      cache.textureIndex[sample] = worldIndexAt(x, width)
      cache.textureFrac[sample] = frac
      sample += 1
    }
    cache.textureWidth = width
    cache.textureStep = step
  }

  for (let sample = 0; sample < cache.textureX.length; sample++) {
    const x = cache.textureX[sample]
    const idx = cache.textureIndex[sample]
    const depth = cache.snowDepth[idx]
    if (depth < 1.2) continue
    const frac = cache.textureFrac[sample]
    const y = snowY[idx] + 1.5 + frac * Math.min(7, depth * 0.22)

    ctx.beginPath()
    ctx.arc(x + (frac - 0.5) * 5, y, 0.35 + frac * 0.35, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(239, 243, 246, ${(0.026 + frac * 0.026) * brightness})`
    ctx.fill()
  }

  // The land's hairline edge, which bare ground keeps too.
  ctx.beginPath()
  ctx.moveTo(0, snowY[0])
  for (let i = 1; i < snow.length; i++) {
    const x = cache.gridX[i]
    const prevX = cache.gridX[i - 1]
    const prevY = snowY[i - 1]
    const y = snowY[i]
    ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2)
  }
  ctx.strokeStyle = `rgba(238, 243, 247, ${0.118 * brightness})`
  ctx.lineWidth = 0.55
  ctx.stroke()

  if (wet > 0.01) {
    ctx.beginPath()
    ctx.moveTo(0, snowY[0] + 1)
    for (let i = 1; i < snow.length; i++) {
      const x = cache.gridX[i]
      ctx.lineTo(x, snowY[i] + 1)
    }
    ctx.strokeStyle = `rgba(177, 198, 211, ${Math.min(0.055, wet * 0.055)})`
    ctx.lineWidth = 0.7
    ctx.stroke()
  }
}

function seededUnit(seed: number) {
  const n = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return n - Math.floor(n)
}

const LIGHT_LEVELS = 8

/**
 * Moonlight on the drifts. The moon hangs over the middle of the view, so a
 * slope that faces it catches light and a slope turned away (the lee of each
 * bank) falls into shadow; both are laid over the snow body (still the current
 * path) as horizontal gradients, so the light changes smoothly along a bank.
 * Crests carry a cold edge of light, and a few crystals glint now and then.
 */
function drawDriftLight(
  ctx: CanvasRenderingContext2D,
  width: number,
  cache: TerrainRenderCache,
  shine: number,
  time: number,
) {
  const { snowY, snowDepth, gridX } = cache
  const count = snowY.length
  const moonX = width / 2
  const span = Math.max(1, gridX[count - 1])
  const litStops = ctx.createLinearGradient(0, 0, span, 0)
  const shadeStops = ctx.createLinearGradient(0, 0, span, 0)
  const crest: Path2D[] = []
  for (let level = 0; level < LIGHT_LEVELS; level++) crest.push(new Path2D())
  const levelOf = (value: number) => Math.max(0, Math.min(LIGHT_LEVELS - 1, Math.round(value * (LIGHT_LEVELS - 1))))
  const shadowStrength = Math.min(1, shine)

  for (let i = 1; i < count; i++) {
    const depth = (snowDepth[i - 1] + snowDepth[i]) * 0.5
    const x0 = gridX[i - 1]
    const x1 = gridX[i]
    // Positive slope: the surface falls away to the right. Measured over a
    // few cells so the light changes smoothly along a bank.
    const left = Math.max(0, i - 3)
    const right = Math.min(count - 1, i + 2)
    const slope = (snowY[right] - snowY[left]) / Math.max(1, gridX[right] - gridX[left])
    // Right under the moon the light comes from above, so the sides fade out there.
    const toward = Math.max(-1, Math.min(1, (moonX - (x0 + x1) / 2) / (width * 0.12)))
    const facing = Math.max(-1, Math.min(1, slope * toward * 5))
    // Thin snow carries little shading of its own.
    const body = Math.min(1, depth / 7)

    if (i % 2 === 0 || i === count - 1) {
      const at = Math.max(0, Math.min(1, ((x0 + x1) * 0.5) / span))
      litStops.addColorStop(at, `rgba(236, 243, 250, ${Math.max(0, facing) * body * 0.15 * shine})`)
      shadeStops.addColorStop(at, `rgba(3, 5, 9, ${Math.max(0, -facing) * body * 0.46 * shadowStrength})`)
    }

    if (depth < 0.8 || x1 <= x0) continue
    // Convex ground (a crest or shoulder) catches the most light.
    const y0 = snowY[i - 1]
    const y1 = snowY[i]
    const before = snowY[Math.max(0, i - 4)]
    const after = snowY[Math.min(count - 1, i + 3)]
    const convex = Math.max(0, Math.min(1, ((before + after) * 0.5 - (y0 + y1) * 0.5) / 5))
    const edge = Math.min(1, 0.2 + Math.max(0, facing) * 0.55 + convex * 0.7) * body
    if (edge > 0.05) {
      const path = crest[levelOf(edge)]
      path.moveTo(x0, y0)
      path.lineTo(x1, y1)
    }
  }

  ctx.fillStyle = shadeStops
  ctx.fill()
  ctx.fillStyle = litStops
  ctx.fill()

  ctx.lineCap = 'round'
  for (let level = 1; level < LIGHT_LEVELS; level++) {
    const amount = level / (LIGHT_LEVELS - 1)
    if (amount > 0.5) {
      ctx.strokeStyle = `rgba(214, 228, 242, ${amount * 0.09 * shine})`
      ctx.lineWidth = 3
      ctx.stroke(crest[level])
    }
    ctx.strokeStyle = `rgba(242, 247, 252, ${Math.min(0.75, amount * 0.46 * shine)})`
    ctx.lineWidth = 0.85
    ctx.stroke(crest[level])
  }

  // Glints: a few crystals on the snow catch the moon for a moment.
  if (shine < 0.15) return
  const glint = Math.min(1, shine)
  for (let i = 2; i < count - 2; i++) {
    const depth = snowDepth[i]
    if (depth < 2.5) continue
    const pick = seededUnit(i * 7.31 + 1.7)
    if (pick > 0.12) continue
    const pace = seededUnit(i * 3.77 + 9.1)
    const twinkle = Math.sin(time * (0.0006 + pace * 0.001) + pick * 900)
    if (twinkle < 0.94) continue
    const peak = (twinkle - 0.94) / 0.06
    const alpha = peak * peak * 0.6 * glint * Math.min(1, depth / 6)
    const x = gridX[i] + (pace - 0.5) * 5
    const y = snowY[i] + 0.9 + pace * Math.min(5, depth * 0.25)
    ctx.fillStyle = `rgba(246, 250, 255, ${alpha})`
    ctx.beginPath()
    ctx.arc(x, y, 0.6 + peak * 0.3, 0, Math.PI * 2)
    ctx.fill()
    if (peak > 0.45) {
      const arm = 1.1 + peak * 2.1
      ctx.strokeStyle = `rgba(246, 250, 255, ${alpha * 0.7})`
      ctx.lineWidth = 0.4
      ctx.beginPath()
      ctx.moveTo(x - arm, y)
      ctx.lineTo(x + arm, y)
      ctx.moveTo(x, y - arm)
      ctx.lineTo(x, y + arm)
      ctx.stroke()
    }
  }
}

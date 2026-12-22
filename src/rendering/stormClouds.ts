import { clamp01, landNoise, smoothPulse, smoothStep } from '../world/distantLandscape'
import { realClock } from '../world/worldClock'

/**
 * The storm's cloud textures: a soft density field, worked out at low
 * resolution and stretched over the sky. The shapes never change, so each size
 * is painted once and kept, and only when a storm first needs it. Painting is
 * cut into rows, so it can be spread over many frames instead of freezing one.
 */
export type StormCloudKind = 'upper' | 'main'

export type StormCloudTextures = {
  bodyCanvas: HTMLCanvasElement
  glowCanvas: HTMLCanvasElement
  revealCanvas: HTMLCanvasElement
}

export function isShortLandscape(viewportWidth: number, viewportHeight: number) {
  return viewportWidth > viewportHeight * 1.35 && viewportHeight <= 520
}

export function stormMapSize(viewportWidth: number, viewportHeight: number, kind: StormCloudKind) {
  const short = isShortLandscape(viewportWidth, viewportHeight)
  return {
    width: short ? 320 : viewportWidth < 700 ? 360 : 460,
    height: kind === 'upper' ? (short ? 120 : 170) : (short ? 145 : 210),
  }
}

export const stormSeed = (kind: StormCloudKind) => (kind === 'upper' ? 27.4 : 83.2)

/** Yields after every row; returns the finished field. */
export function* stormDensityRows(mapWidth: number, mapHeight: number, kind: StormCloudKind): Generator<void, Float32Array> {
  const seed = stormSeed(kind)
  const density = new Float32Array(mapWidth * mapHeight)
  const broad = landNoise(seed + 8.4)
  const mid = landNoise(seed + 17.9)
  const fine = landNoise(seed + 29.6)
  const warpXAt = landNoise(seed + 41.3)
  const warpYAt = landNoise(seed + 53.7)
  const interiorAt = landNoise(seed + 67.2)
  const mediumAt = landNoise(seed + 79.9)
  const detailAt = landNoise(seed + 96.4)
  const wispAt = landNoise(seed + 121.8)
  const hangingAt = landNoise(seed + 143.6)
  const thinningAt = landNoise(seed + 171.2)

  // The cloud's underside depends only on where you are across the sky.
  const cloudBases = new Float64Array(mapWidth)
  for (let x = 0; x < mapWidth; x++) {
    const nx = x / (mapWidth - 1)
    const broadBase = broad(nx * 0.92 + 3.2, 1.7)
    const midBase = mid(nx * 2.45 + 7.8, 4.1)
    const fineBase = fine(nx * 5.2 + 1.4, 2.8)
    cloudBases[x] = kind === 'upper'
      ? 0.49 + broadBase * 0.115 + midBase * 0.050 + fineBase * 0.016
      : 0.665 + broadBase * 0.105 + midBase * 0.064 + fineBase * 0.020
  }

  for (let y = 0; y < mapHeight; y++) {
    yield
    const ny = y / (mapHeight - 1)

    for (let x = 0; x < mapWidth; x++) {
      const nx = x / (mapWidth - 1)

      // Build the storm as a continuous ceiling with an irregular, torn lower
      // edge rather than a collection of rounded cloud bodies. Long horizontal
      // wavelengths establish the front; smaller warped noise only breaks up
      // the underside and internal density.
      const cloudBase = cloudBases[x]

      const warpX = warpXAt(nx * 1.35 + 5.1, ny * 1.05 + 2.2) * 0.095
      const warpY = warpYAt(nx * 1.05 + 8.4, ny * 1.55 + 0.9) * 0.070
      const interior = interiorAt((nx + warpX) * 1.55 + 2.0, (ny + warpY) * 1.15 + 5.5)
      const medium = mediumAt((nx - warpX * 0.45) * 3.6 + 6.3, (ny + warpY) * 2.8 + 1.8)
      const detail = detailAt(nx * 7.8 + 1.1, ny * 5.9 + 8.2)

      const signedDepth = cloudBase - ny
      const ceilingMass = smoothStep(clamp01((signedDepth + (kind === 'upper' ? 0.17 : 0.20)) / (kind === 'upper' ? 0.25 : 0.29)))
      const internalVariation = clamp01(0.82 + interior * 0.22 + medium * 0.11 + detail * 0.035)

      // Wisps extend below the main deck only where the noise supports them;
      // this makes the base fray and dissolve instead of forming scallops.
      const undersideBand = 1 - smoothStep(clamp01(Math.abs(ny - cloudBase) / (kind === 'upper' ? 0.22 : 0.25)))
      const wispNoise = clamp01((wispAt(nx * 2.15 + 9.1, ny * 4.15 + 3.7) + 0.30) * 1.18)
      const hangingNoise = clamp01((hangingAt(nx * 4.9 + 2.7, ny * 2.25 + 6.8) + 0.22) * 1.10)
      const belowBase = smoothStep(clamp01((ny - cloudBase + 0.025) / 0.17))
      const wisps = undersideBand * belowBase * wispNoise * hangingNoise * (kind === 'upper' ? 0.22 : 0.34)

      // Sparse broad thinning keeps the cloud deck alive without punching round
      // holes into it. The storm remains one coherent moving atmospheric mass.
      const thinning = thinningAt(nx * 1.18 + 11.3, ny * 0.86 + 1.5)
      const openness = 0.90 + thinning * 0.11
      let localDensity = ceilingMass * internalVariation * openness + wisps
      localDensity = clamp01(localDensity)
      localDensity = smoothStep(localDensity)

      density[y * mapWidth + x] = localDensity
    }
  }
  return density
}

function createTintedCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function* paintStormClouds(mapWidth: number, mapHeight: number, kind: StormCloudKind): Generator<void, StormCloudTextures> {
  const density = yield* stormDensityRows(mapWidth, mapHeight, kind)

  const bodyCanvas = createTintedCanvas(mapWidth, mapHeight)
  const glowCanvas = createTintedCanvas(mapWidth, mapHeight)
  const revealCanvas = createTintedCanvas(mapWidth, mapHeight)
  const bodyCtx = bodyCanvas.getContext('2d')!
  const glowCtx = glowCanvas.getContext('2d')!
  const revealCtx = revealCanvas.getContext('2d')!
  const bodyImage = bodyCtx.createImageData(mapWidth, mapHeight)
  const glowImage = glowCtx.createImageData(mapWidth, mapHeight)
  const revealImage = revealCtx.createImageData(mapWidth, mapHeight)
  const bodyPixels = bodyImage.data
  const glowPixels = glowImage.data
  const revealPixels = revealImage.data

  for (let y = 0; y < mapHeight; y++) {
    if (y % 8 === 0) yield
    const ny = y / (mapHeight - 1)
    for (let x = 0; x < mapWidth; x++) {
      const i = y * mapWidth + x
      const d = density[i]
      const below = y < mapHeight - 1 ? density[i + mapWidth] : 0
      const below2 = y < mapHeight - 2 ? density[i + mapWidth * 2] : 0
      const above = y > 0 ? density[i - mapWidth] : d
      const edge = clamp01((d - below) * 2.4)
      const internal = clamp01((d - above) * 1.9)
      const lowerMask = smoothPulse(0.14, 0.30, 0.88, 1.00, ny)
      const moonBias = 0.70 + 0.30 * (1 - Math.abs((x / (mapWidth - 1)) - 0.5) * 2)
      const wispMask = smoothPulse(0.22, 0.42, 0.86, 0.98, ny)

      const bodyAlpha = Math.round(Math.pow(d, 1.15) * (kind === 'upper' ? 150 : 181))
      const glowAlpha = Math.round(clamp01(edge * 0.78 + (d - below2) * 0.22) * lowerMask * moonBias * (kind === 'upper' ? 19 : 29))
      const revealAlpha = Math.round(clamp01(d * 0.40 + edge * 1.02 + internal * 0.58 + wispMask * d * 0.16) * (kind === 'upper' ? 118 : 158))
      const softFold = Math.round(clamp01(internal * 0.60 + d * 0.14) * (kind === 'upper' ? 24 : 34))

      const bi = i * 4
      bodyPixels[bi] = kind === 'upper' ? 5 : 3
      bodyPixels[bi + 1] = kind === 'upper' ? 6 : 4
      bodyPixels[bi + 2] = kind === 'upper' ? 8 : 6
      bodyPixels[bi + 3] = bodyAlpha

      glowPixels[bi] = 130
      glowPixels[bi + 1] = 138
      glowPixels[bi + 2] = 146
      glowPixels[bi + 3] = glowAlpha

      revealPixels[bi] = 112 + softFold
      revealPixels[bi + 1] = 120 + softFold
      revealPixels[bi + 2] = 128 + softFold
      revealPixels[bi + 3] = revealAlpha
    }
  }

  bodyCtx.putImageData(bodyImage, 0, 0)
  glowCtx.putImageData(glowImage, 0, 0)
  revealCtx.putImageData(revealImage, 0, 0)

  return { bodyCanvas, glowCanvas, revealCanvas }
}

type Painting = { work: Generator<void, StormCloudTextures>; done: StormCloudTextures | null }
const paintings = new Map<string, Painting>()

/**
 * The clouds for this screen, or null while they are still being painted. Each
 * call paints for up to budgetMs; pass Infinity to finish them now.
 */
export function stormClouds(viewportWidth: number, viewportHeight: number, kind: StormCloudKind, budgetMs: number) {
  const size = stormMapSize(viewportWidth, viewportHeight, kind)
  const key = `${kind}:${size.width}x${size.height}`
  let painting = paintings.get(key)
  if (!painting) {
    painting = { work: paintStormClouds(size.width, size.height, kind), done: null }
    paintings.set(key, painting)
  }
  const start = realClock.now()
  while (!painting.done) {
    const step = painting.work.next()
    if (step.done) painting.done = step.value
    else if (realClock.now() - start >= budgetMs) return null
  }
  return painting.done
}

import { worldBaseY } from './worldState'
import { worldClock } from './worldClock'

export function seededFrac(seed: number) {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
  return n - Math.floor(n)
}

export function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

export function smoothStep(value: number) {
  return value * value * (3 - 2 * value)
}

export function smoothPulse(edge0: number, edge1: number, edge2: number, edge3: number, x: number) {
  return clamp01((x - edge0) / (edge1 - edge0)) * (1 - clamp01((x - edge2) / (edge3 - edge2)))
}

function hash2D(ix: number, iy: number, seed: number) {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123
  return n - Math.floor(n)
}

function valueNoise2D(x: number, y: number, seed: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = smoothStep(x - ix)
  const fy = smoothStep(y - iy)

  const v00 = hash2D(ix, iy, seed)
  const v10 = hash2D(ix + 1, iy, seed)
  const v01 = hash2D(ix, iy + 1, seed)
  const v11 = hash2D(ix + 1, iy + 1, seed)

  const a = v00 + (v10 - v00) * fx
  const b = v01 + (v11 - v01) * fx
  return a + (b - a) * fy
}

export function fbm2D(x: number, y: number, seed: number) {
  let total = 0
  let amplitude = 0.58
  let frequency = 1
  let normalizer = 0

  for (let octave = 0; octave < 4; octave++) {
    total += (valueNoise2D(x * frequency, y * frequency, seed + octave * 19.3) * 2 - 1) * amplitude
    normalizer += amplitude
    amplitude *= 0.52
    frequency *= 2.03
  }

  return total / normalizer
}

const LATTICE = 160

/**
 * fbm2D for one seed, remembering the lattice values it has already worked out.
 * Gives exactly the same numbers, far faster when filling a whole texture.
 */
export function landNoise(seed: number) {
  const octaves = [0, 1, 2, 3].map((octave) => ({
    seed: seed + octave * 19.3,
    known: new Float64Array(LATTICE * LATTICE).fill(-1),
  }))

  const corner = (octave: { seed: number; known: Float64Array }, ix: number, iy: number) => {
    if (ix < 0 || iy < 0 || ix >= LATTICE || iy >= LATTICE) return hash2D(ix, iy, octave.seed)
    const i = iy * LATTICE + ix
    let value = octave.known[i]
    if (value < 0) {
      value = hash2D(ix, iy, octave.seed)
      octave.known[i] = value
    }
    return value
  }

  return (x: number, y: number) => {
    let total = 0
    let amplitude = 0.58
    let frequency = 1
    let normalizer = 0
    for (const octave of octaves) {
      const px = x * frequency
      const py = y * frequency
      const ix = Math.floor(px)
      const iy = Math.floor(py)
      const fx = smoothStep(px - ix)
      const fy = smoothStep(py - iy)
      const v00 = corner(octave, ix, iy)
      const v01 = corner(octave, ix, iy + 1)
      const a = v00 + (corner(octave, ix + 1, iy) - v00) * fx
      const b = v01 + (corner(octave, ix + 1, iy + 1) - v01) * fx
      total += ((a + (b - a) * fy) * 2 - 1) * amplitude
      normalizer += amplitude
      amplitude *= 0.52
      frequency *= 2.03
    }
    return total / normalizer
  }
}

/*
 * The hidden land: one place, the same for everyone, that light reveals.
 *
 * Far back, a mountain range with snow on its peaks, highest at the sides and
 * opening into a valley under the moon. In front, forested hills with mist
 * lying between them. Then the near shore: a dense dark forest, a headland
 * with one great old tree, a small cabin, and a lake in front of it all that
 * mirrors the whole world when it is lit.
 *
 * Geometry is computed once per screen size and cached. A fully lit picture
 * (night or dawn) is rendered once into an offscreen canvas, so a lightning
 * flash only fades that picture in and costs next to nothing.
 */

export type LandLayer = 'far' | 'mid' | 'near'

function bump(nx: number, centre: number, width: number, amplitude: number) {
  const d = (nx - centre) / width
  return amplitude * Math.exp(-d * d)
}

/** Ground line of a layer (no trees), as a fraction of height. */
function groundNorm(layer: LandLayer, nx: number) {
  if (layer === 'far') {
    // Massifs at both sides, a low saddle under the moon.
    const envelope = 0.735
      - bump(nx, 0.09, 0.13, 0.205)
      - bump(nx, 0.25, 0.09, 0.115)
      - bump(nx, 0.37, 0.06, 0.045)
      - bump(nx, 0.66, 0.07, 0.07)
      - bump(nx, 0.81, 0.10, 0.24)
      - bump(nx, 0.95, 0.07, 0.15)
    const mountain = clamp01((0.735 - envelope) / 0.18)
    // Ridged noise sharpens the peaks into crags; only where it is mountainous.
    const ridged = 1 - Math.abs(fbm2D(nx * 11 + 3.7, 1.9, 901.3))
    const crag = Math.pow(ridged, 3) * 0.05 * mountain
    const grit = fbm2D(nx * 38 + 1.1, 4.2, 77.7) * 0.006 * mountain
    return envelope - crag - grit
  }
  if (layer === 'mid') {
    return 0.742
      - bump(nx, 0.03, 0.10, 0.035)
      - bump(nx, 0.30, 0.13, 0.04)
      - bump(nx, 0.70, 0.14, 0.05)
      - bump(nx, 0.97, 0.08, 0.03)
      + fbm2D(nx * 4.2 + 8.8, 2.2, 317.9) * 0.008
  }
  // Near shore: low, with a headland on the left that carries the great tree.
  return 0.797
    - bump(nx, 0.17, 0.06, 0.03)
    - bump(nx, 0.88, 0.07, 0.018)
    + fbm2D(nx * 6.1 + 2.4, 5.1, 611.8) * 0.004
}

type Geometry = {
  width: number
  height: number
  /** Top of each layer (ground plus forest) per pixel column. */
  top: Record<LandLayer, Float32Array>
  /** Ground under the trees per pixel column. */
  ground: Record<LandLayer, Float32Array>
  lakeTop: number
  /** The railway along the near shore: the ground, smoothed into a gentle grade. */
  track: Float32Array
  greatTree: { x: number; y: number; size: number }
  cabin: { x: number; y: number; size: number }
  waterfall: { x: number; top: number; bottom: number }
}

let geometry: Geometry | null = null

function forest(ground: Float32Array, width: number, height: number, layer: 'mid' | 'near') {
  const top = Float32Array.from(ground)
  const scale = Math.max(0.55, Math.min(1.3, height / 1080))
  const seed = layer === 'mid' ? 41.7 : 83.9
  const spacing = layer === 'mid' ? 5 : 7
  let x = 0
  let i = 0
  while (x < width + 30) {
    const nx = x / Math.max(1, width)
    // Woods come and go: clearings where the noise dips.
    const density = fbm2D(nx * (layer === 'mid' ? 3.2 : 4.6) + seed, 1.7, seed * 3.1)
    const present = density > (layer === 'mid' ? -0.28 : -0.12)
    if (present) {
      const tall = layer === 'mid' ? 7 + seededFrac(seed + i * 1.37) * 11 : 12 + seededFrac(seed + i * 1.37) * 18
      const h = tall * scale * (0.75 + Math.max(0, density) * 0.7)
      const deciduous = layer === 'near' && seededFrac(seed + i * 4.1) < 0.22
      const half = h * (deciduous ? 0.42 : 0.26 + seededFrac(seed + i * 2.3) * 0.1)
      const xi = Math.round(x)
      const base = ground[Math.max(0, Math.min(width, xi))]
      for (let px = Math.max(0, Math.floor(x - half)); px <= Math.min(width, Math.ceil(x + half)); px++) {
        const d = Math.abs(px - x) / half
        if (d > 1) continue
        const rise = deciduous ? Math.sqrt(1 - d * d) * 0.8 + 0.2 * (1 - d) : Math.pow(1 - d, 1.15)
        const y = base - h * rise
        if (y < top[px]) top[px] = y
      }
    }
    x += spacing * scale * (0.6 + seededFrac(seed + i * 7.9) * 0.9)
    i++
  }
  return top
}

function buildGeometry(width: number, height: number): Geometry {
  const columns = Math.ceil(width) + 1
  const make = (layer: LandLayer) => {
    const g = new Float32Array(columns)
    for (let x = 0; x < columns; x++) g[x] = groundNorm(layer, x / Math.max(1, width)) * height
    return g
  }
  const ground = { far: make('far'), mid: make('mid'), near: make('near') }
  const top = {
    far: ground.far,
    mid: forest(ground.mid, width, height, 'mid'),
    near: forest(ground.near, width, height, 'near'),
  }
  const base = worldBaseY(height)
  const lakeTop = Math.min(base - 8, height * 0.806)
  const scale = Math.max(0.55, Math.min(1.3, height / 1080))
  const treeX = Math.round(width * 0.17)
  // The waterfall falls down the steepest face of the right-hand massif.
  let fallX = Math.round(width * 0.75)
  let steepest = 0
  for (let x = Math.round(width * 0.7); x < width * 0.78; x++) {
    const slope = ground.far[x] - ground.far[x - 2]
    if (slope > steepest) { steepest = slope; fallX = x }
  }
  // The railway follows the shore on a smoothed grade, a little above the water.
  const track = new Float32Array(columns)
  const reach = Math.max(8, Math.round(40 * scale))
  for (let x = 0; x < columns; x++) {
    let sum = 0
    let n = 0
    for (let k = x - reach; k <= x + reach; k += 4) { sum += ground.near[Math.max(0, Math.min(columns - 1, k))]; n++ }
    track[x] = Math.min(sum / n, lakeTop - 3 * scale)
  }
  return {
    width,
    height,
    top,
    ground,
    lakeTop,
    track,
    greatTree: { x: treeX, y: ground.near[treeX] + 1, size: 104 * scale },
    cabin: { x: Math.round(width * 0.705), y: ground.near[Math.round(width * 0.705)] + 1, size: 14 * scale },
    waterfall: { x: fallX, top: ground.far[fallX] + (ground.mid[fallX] - ground.far[fallX]) * 0.35, bottom: ground.mid[fallX] - 2 * scale },
  }
}

function geometryFor(width: number, height: number) {
  if (!geometry || geometry.width !== width || geometry.height !== height) geometry = buildGeometry(width, height)
  return geometry
}

/** Top of a layer (including its forest) at x. */
export function distantRidgeY(x: number, width: number, height: number, layer: LandLayer) {
  const g = geometryFor(width, height)
  return g.top[layer][Math.max(0, Math.min(g.top[layer].length - 1, Math.round(x)))]
}

/** The highest land edge at x: what hides the sky behind it. */
export function skylineY(x: number, width: number, height: number) {
  const g = geometryFor(width, height)
  const i = Math.max(0, Math.min(g.top.far.length - 1, Math.round(x)))
  return Math.min(g.top.far[i], g.top.mid[i], g.top.near[i], g.lakeTop)
}

/** The lake's surface: level, at the foot of the near shore. */
export function lakeTopY(width: number, height: number) {
  return geometryFor(width, height).lakeTop
}

function layerPath(ctx: CanvasRenderingContext2D, line: Float32Array, width: number, floor: number) {
  ctx.beginPath()
  ctx.moveTo(0, floor)
  for (let x = 0; x < line.length; x += 2) ctx.lineTo(x, line[x])
  ctx.lineTo(width, line[line.length - 1])
  ctx.lineTo(width, floor)
  ctx.closePath()
}

/** The great old tree on the headland: a broad, gnarled crown on a leaning trunk. */
function greatTreePath(ctx: CanvasRenderingContext2D, tree: Geometry['greatTree']) {
  const { x, y, size } = tree
  ctx.beginPath()
  // Trunk, thick at the root, leaning a little toward the water.
  ctx.moveTo(x - size * 0.09, y)
  ctx.quadraticCurveTo(x - size * 0.03, y - size * 0.22, x - size * 0.02, y - size * 0.42)
  ctx.lineTo(x + size * 0.06, y - size * 0.42)
  ctx.quadraticCurveTo(x + size * 0.05, y - size * 0.2, x + size * 0.12, y)
  ctx.closePath()
  // Two big limbs forking from the trunk into the crown.
  const limbs: Array<[number, number, number]> = [[-0.3, -0.68, 0.06], [0.28, -0.72, 0.055], [0.02, -0.78, 0.05]]
  for (const [dx, dy, w] of limbs) {
    ctx.moveTo(x - size * 0.01, y - size * 0.38)
    ctx.quadraticCurveTo(x + size * dx * 0.3, y + size * dy * 0.75, x + size * dx, y + size * dy)
    ctx.lineTo(x + size * (dx + w), y + size * (dy + w * 0.4))
    ctx.quadraticCurveTo(x + size * dx * 0.3 + size * w, y + size * dy * 0.7, x + size * 0.07, y - size * 0.36)
    ctx.closePath()
  }
  // Crown: many small overlapping clumps over a broad, uneven dome, denser in
  // the middle, broken at the edges so the sky shows through in places.
  for (let leaf = 0; leaf < 120; leaf++) {
    const u = seededFrac(leaf * 1.913 + 0.37) * 2 - 1
    const v = seededFrac(leaf * 2.717 + 0.91)
    const dome = Math.sqrt(Math.max(0, 1 - u * u))
    // An old oak: a broad, tall, lumpy crown, slightly lopsided to the left.
    const cx = x + size * (-0.03 + u * 0.56)
    const cy = y - size * (0.56 + dome * (0.12 + v * 0.42)) + size * 0.05 * Math.sin(u * 5 + v * 4)
    const big = seededFrac(leaf * 3.31 + 2.2)
    const r = size * (0.05 + big * big * 0.11) * (0.6 + dome * 0.55)
    ctx.moveTo(cx + r * 1.15, cy)
    ctx.ellipse(cx, cy, r * 1.15, r, 0, 0, Math.PI * 2)
  }
  // A bare branch reaching out over the water: where the owl sits.
  ctx.moveTo(x + size * 0.05, y - size * 0.5)
  ctx.quadraticCurveTo(x + size * 0.45, y - size * 0.56, x + size * 0.78, y - size * 0.47)
  ctx.lineTo(x + size * 0.78, y - size * 0.462)
  ctx.quadraticCurveTo(x + size * 0.45, y - size * 0.535, x + size * 0.05, y - size * 0.475)
  ctx.closePath()
}

/** A small cabin with a pitched roof and a chimney. Nobody is ever seen. */
function cabinPath(ctx: CanvasRenderingContext2D, cabin: Geometry['cabin']) {
  const { x, y, size } = cabin
  ctx.beginPath()
  ctx.moveTo(x - size, y)
  ctx.lineTo(x - size, y - size * 0.8)
  ctx.lineTo(x - size * 1.15, y - size * 0.8)
  ctx.lineTo(x, y - size * 1.55)
  ctx.lineTo(x + size * 1.15, y - size * 0.8)
  ctx.lineTo(x + size, y - size * 0.8)
  ctx.lineTo(x + size, y)
  ctx.closePath()
  ctx.rect(x + size * 0.45, y - size * 1.6, size * 0.26, size * 0.55)
}

/** The railway's height at x along the near shore. */
export function shoreTrackY(x: number, width: number, height: number) {
  const g = geometryFor(width, height)
  return g.track[Math.max(0, Math.min(g.track.length - 1, Math.round(x)))]
}

/** The near shore's ground at x (the foot of its trees). */
export function nearGroundY(x: number, width: number, height: number) {
  const g = geometryFor(width, height)
  return g.ground.near[Math.max(0, Math.min(g.ground.near.length - 1, Math.round(x)))]
}

/** Top of the near shore's trees at x: anything behind them and below this is hidden. */
export function shoreCoverY(x: number, width: number, height: number) {
  const g = geometryFor(width, height)
  return g.top.near[Math.max(0, Math.min(g.top.near.length - 1, Math.round(x)))]
}

/** A path covering the near shore's trees (and the great oak): what stands in front of the railway. */
export function shoreTreesPath(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const g = geometryFor(width, height)
  greatTreePath(ctx, g.greatTree)
  const top = g.top.near
  const ground = g.ground.near
  ctx.moveTo(0, ground[0])
  for (let x = 0; x < top.length; x += 2) ctx.lineTo(x, top[x])
  for (let x = top.length - 1; x >= 0; x -= 2) ctx.lineTo(x, ground[x] - 0.5)
  ctx.closePath()
}

/**
 * The owl's perch: a point on the great oak's bare branch over the water, and
 * how big the tree is drawn (so the owl can be sized to match).
 */
export function owlPerch(width: number, height: number) {
  const { x, y, size } = geometryFor(width, height).greatTree
  // A point most of the way out along the branch's curve.
  const t = 0.62
  const p0 = [x + size * 0.05, y - size * 0.5]
  const p1 = [x + size * 0.45, y - size * 0.56]
  const p2 = [x + size * 0.78, y - size * 0.47]
  const along = (a: number, b: number, c: number) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c
  return { x: along(p0[0], p1[0], p2[0]), y: along(p0[1], p1[1], p2[1]), size }
}

/** Where the cabin stands: x is its middle, y its doorstep, size its half-width. */
export function cabinSpot(width: number, height: number) {
  return geometryFor(width, height).cabin
}

/** Black land: hides the stars behind it and nothing else. */
export function drawLandSilhouette(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const g = geometryFor(width, height)
  const base = worldBaseY(height)
  ctx.fillStyle = '#000'
  for (const layer of ['far', 'mid', 'near'] as const) {
    layerPath(ctx, g.top[layer], width, base + 2)
    ctx.fill()
  }
  greatTreePath(ctx, g.greatTree)
  ctx.fill()
  cabinPath(ctx, g.cabin)
  ctx.fill()
  ctx.fillRect(0, g.lakeTop, width, base - g.lakeTop + 2)
}

type Palette = {
  sky: [number, number, number, number]
  far: [string, string]
  snow: string
  mid: string
  near: string
  mist: string
  rim: string
  fall: string
  mirror: number
}

const NIGHT: Palette = {
  sky: [150, 166, 182, 0.16],
  far: ['rgb(58, 66, 77)', 'rgb(24, 29, 35)'],
  snow: 'rgba(214, 224, 236, 0.5)',
  mid: 'rgb(13, 17, 21)',
  near: 'rgb(2, 3, 4)',
  mist: '170, 186, 202',
  rim: '196, 212, 232',
  fall: 'rgba(206, 218, 230, 0.22)',
  mirror: 0.62,
}

const DAWN: Palette = {
  sky: [222, 157, 113, 0.18],
  far: ['rgb(92, 62, 70)', 'rgb(48, 36, 44)'],
  snow: 'rgba(255, 196, 172, 0.55)',
  mid: 'rgb(26, 24, 31)',
  near: 'rgb(5, 8, 11)',
  mist: '226, 168, 140',
  rim: '255, 190, 160',
  fall: 'rgba(255, 214, 190, 0.2)',
  mirror: 0.7,
}

// Under an aurora: green light behind the range, green on the snow and the
// mist, the lake holding the sky's colour.
const AURORA: Palette = {
  sky: [96, 214, 150, 0.2],
  far: ['rgb(44, 74, 66)', 'rgb(20, 34, 32)'],
  snow: 'rgba(170, 240, 200, 0.5)',
  mid: 'rgb(11, 20, 19)',
  near: 'rgb(2, 4, 4)',
  mist: '140, 214, 176',
  rim: '160, 246, 196',
  fall: 'rgba(170, 236, 200, 0.2)',
  mirror: 0.7,
}

export type LandTone = 'night' | 'dawn' | 'aurora'
const PALETTES: Record<LandTone, Palette> = { night: NIGHT, dawn: DAWN, aurora: AURORA }
const toneOf = (tone: LandTone | boolean): LandTone => tone === true ? 'dawn' : tone === false ? 'night' : tone

function renderLit(ctx: CanvasRenderingContext2D, width: number, height: number, palette: Palette, snow: number) {
  const g = geometryFor(width, height)
  const base = worldBaseY(height)
  const scale = Math.max(0.55, Math.min(1.3, height / 1080))
  let peak = height
  for (let x = 0; x < g.top.far.length; x++) peak = Math.min(peak, g.top.far[x])

  // Sky light gathered behind the range.
  const [r, gg, b, a] = palette.sky
  const sky = ctx.createLinearGradient(0, peak - height * 0.12, 0, g.lakeTop)
  sky.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 0)`)
  sky.addColorStop(0.55, `rgba(${r}, ${gg}, ${b}, ${a * 0.55})`)
  sky.addColorStop(1, `rgba(${r}, ${gg}, ${b}, ${a})`)
  ctx.fillStyle = sky
  ctx.fillRect(0, peak - height * 0.12, width, g.lakeTop - peak + height * 0.12)

  // The far range, lighter with distance, snow on everything above the snowline.
  layerPath(ctx, g.top.far, width, g.lakeTop)
  const rock = ctx.createLinearGradient(0, peak, 0, height * 0.74)
  rock.addColorStop(0, palette.far[0])
  rock.addColorStop(1, palette.far[1])
  ctx.fillStyle = rock
  ctx.fill()
  ctx.save()
  ctx.clip()
  // Moonlight: the moon hangs over the valley, so slopes falling toward it
  // catch a cold sheen and slopes turned away sink into shadow. Every crest
  // keeps a thin rim of light.
  const moonX = width / 2
  const far = g.top.far
  // How squarely each column faces the moon, smoothed across whole slopes so
  // light falls on faces, not stripes.
  const k = Math.max(4, Math.round(14 * scale))
  const raw = new Float32Array(far.length)
  for (let x = 0; x < far.length; x++) {
    const slope = (far[Math.min(far.length - 1, x + k)] - far[Math.max(0, x - k)]) / (2 * k)
    raw[x] = slope * Math.sign(moonX - x) * 1.6
  }
  const facingAt = new Float32Array(far.length)
  const radius = Math.round(30 * scale)
  let sum = 0
  for (let x = -radius; x < far.length + radius; x++) {
    sum += raw[Math.min(far.length - 1, Math.max(0, x + radius))] - raw[Math.min(far.length - 1, Math.max(0, x - radius - 1))]
    if (x >= 0 && x < far.length) facingAt[x] = Math.max(-1, Math.min(1, sum / (2 * radius + 1)))
  }
  // Painted unfiltered into a scratch canvas, then laid over the rock once,
  // blurred, so neighbouring columns melt together.
  const ratio = ctx.canvas.width / width
  const light = document.createElement('canvas')
  light.width = ctx.canvas.width
  light.height = ctx.canvas.height
  const l = light.getContext('2d')
  if (l) {
    l.scale(ratio, ratio)
    for (let x = 0; x < far.length; x += 2) {
      const facing = facingAt[x]
      const y = far[x]
      if (facing > 0) {
        const reach = (40 + facing * 110) * scale
        const sheen = l.createLinearGradient(0, y, 0, y + reach)
        sheen.addColorStop(0, `rgba(${palette.rim}, ${0.08 + facing * 0.14})`)
        sheen.addColorStop(1, `rgba(${palette.rim}, 0)`)
        l.fillStyle = sheen
        l.fillRect(x, y, 2.5, reach)
      } else {
        const reach = (60 - facing * 160) * scale
        const shade = l.createLinearGradient(0, y + 6 * scale, 0, y + reach)
        shade.addColorStop(0, `rgba(0, 0, 0, ${-facing * 0.26})`)
        shade.addColorStop(1, 'rgba(0, 0, 0, 0)')
        l.fillStyle = shade
        l.fillRect(x, y + 6 * scale, 2.5, reach)
      }
    }
    ctx.filter = `blur(${(6 * scale).toFixed(1)}px)`
    ctx.drawImage(light, 0, 0, width, height)
  }
  ctx.filter = 'none'
  // Snow caps follow the crest and reach further down the high peaks, with a
  // ragged lower edge; three stacked passes give a soft, uneven fade.
  const snowline = height * 0.62
  const snowDepth = (x: number) => {
    const y = g.top.far[x]
    if (y > snowline) return 0
    const reach = (snowline - y) * 0.55 + 6 * scale
    const ragged = fbm2D(x * 0.018 + 2.2, 6.1, 51.1) * 0.5 + 0.5
    const gully = Math.pow(fbm2D(x * 0.06 + 9.4, 1.2, 12.4) * 0.5 + 0.5, 2)
    return reach * (0.35 + ragged * 0.75) * (0.55 + gully * 0.9)
  }
  // Blurred: the lit picture is drawn once and cached, so this is cheap.
  ctx.filter = `blur(${(2.2 * scale).toFixed(1)}px)`
  for (const [fraction, alpha] of [[1, 0.3], [0.6, 0.4]] as const) {
    ctx.beginPath()
    ctx.moveTo(0, g.top.far[0])
    for (let x = 0; x < g.top.far.length; x += 2) ctx.lineTo(x, g.top.far[x] - 1)
    for (let x = g.top.far.length - 1; x >= 0; x -= 2) ctx.lineTo(x, g.top.far[x] + snowDepth(x) * fraction)
    ctx.closePath()
    ctx.globalAlpha = alpha
    ctx.fillStyle = palette.snow
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  // A crisp bright edge right on the crest, where the snow catches the light.
  ctx.beginPath()
  for (let x = 0; x < g.top.far.length; x += 2) {
    if (g.top.far[x] > snowline) { ctx.moveTo(x + 2, g.top.far[Math.min(g.top.far.length - 1, x + 2)] + 0.5); continue }
    ctx.lineTo(x, g.top.far[x] + 0.5)
  }
  ctx.strokeStyle = palette.snow
  ctx.lineWidth = 1
  ctx.stroke()
  // A soft rim of moonlight along the whole crest, glowing where it faces the moon.
  ctx.filter = `blur(${(1.2 * scale).toFixed(1)}px)`
  for (let x = 0; x < far.length - 4; x += 4) {
    const facing = facingAt[x]
    ctx.strokeStyle = `rgba(${palette.rim}, ${(0.24 + Math.max(0, facing) * 0.4).toFixed(3)})`
    ctx.lineWidth = (1.1 + Math.max(0, facing) * 0.9) * scale
    ctx.beginPath()
    ctx.moveTo(x, far[x] + 0.6)
    ctx.lineTo(x + 4, far[x + 4] + 0.6)
    ctx.stroke()
  }
  ctx.filter = 'none'
  // (Ridgelines removed: drawn as strokes they read as cables.)
  // The waterfall: a pale broken thread down the right-hand face, misting at its foot.
  const fall = g.waterfall
  const length = fall.bottom - fall.top
  for (let step = 0; step < 1; step += 0.04) {
    const y = fall.top + step * length
    const x = fall.x + Math.sin(step * 9) * 1.5 * scale
    const flicker = seededFrac(step * 91.7) < 0.25 ? 0.3 : 1
    ctx.globalAlpha = (0.25 + step * 0.35) * flicker
    ctx.fillStyle = palette.fall
    ctx.fillRect(x - 0.6 * scale, y, 1.2 * scale, length * 0.03)
  }
  ctx.globalAlpha = 1
  const spray = ctx.createRadialGradient(fall.x, fall.bottom, 0, fall.x, fall.bottom, 14 * scale)
  spray.addColorStop(0, palette.fall)
  spray.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = spray
  ctx.fillRect(fall.x - 14 * scale, fall.bottom - 14 * scale, 28 * scale, 28 * scale)
  ctx.restore()

  // Mist in the valley between the range and the forested hills.
  let midTop = height
  for (let x = 0; x < g.top.mid.length; x++) midTop = Math.min(midTop, g.top.mid[x])
  const mistHigh = ctx.createLinearGradient(0, midTop - height * 0.05, 0, g.lakeTop)
  mistHigh.addColorStop(0, `rgba(${palette.mist}, 0)`)
  mistHigh.addColorStop(0.4, `rgba(${palette.mist}, 0.13)`)
  mistHigh.addColorStop(1, `rgba(${palette.mist}, 0.04)`)
  ctx.fillStyle = mistHigh
  ctx.fillRect(0, midTop - height * 0.05, width, g.lakeTop - midTop + height * 0.05)

  layerPath(ctx, g.top.mid, width, g.lakeTop)
  ctx.fillStyle = palette.mid
  ctx.fill()
  // The treetops on the hills catch a faint edge of moonlight.
  ctx.beginPath()
  for (let x = 0; x < g.top.mid.length; x += 2) ctx.lineTo(x, g.top.mid[x] + 0.4)
  ctx.strokeStyle = `rgba(${palette.rim}, 0.13)`
  ctx.lineWidth = 0.9
  ctx.stroke()

  // Lower mist, lying on the water's edge in front of the hills.
  const mistLow = ctx.createLinearGradient(0, g.lakeTop - height * 0.045, 0, g.lakeTop)
  mistLow.addColorStop(0, `rgba(${palette.mist}, 0)`)
  mistLow.addColorStop(1, `rgba(${palette.mist}, 0.09)`)
  ctx.fillStyle = mistLow
  ctx.fillRect(0, g.lakeTop - height * 0.045, width, height * 0.045)

  layerPath(ctx, g.top.near, width, g.lakeTop + 0.5)
  ctx.fillStyle = palette.near
  ctx.fill()
  greatTreePath(ctx, g.greatTree)
  ctx.fill()
  cabinPath(ctx, g.cabin)
  ctx.fill()

  // Fresh snow dusts the forest tops.
  if (snow > 0.05) {
    ctx.strokeStyle = `rgba(214, 224, 236, ${(0.22 * snow).toFixed(3)})`
    ctx.lineWidth = 1.2
    for (const layer of ['mid', 'near'] as const) {
      ctx.beginPath()
      const line = g.top[layer]
      ctx.moveTo(0, line[0] + 0.6)
      for (let x = 2; x < line.length; x += 2) ctx.lineTo(x, line[x] + 0.6)
      ctx.stroke()
    }
  }

  // The lake: the whole lit world upside down, broken into ripples, darker
  // toward us.
  const depth = base - g.lakeTop
  if (depth > 4) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, g.lakeTop, width, depth + 2)
    ctx.clip()
    ctx.fillStyle = '#000'
    ctx.fillRect(0, g.lakeTop, width, depth + 2)
    const source = ctx.canvas
    const ratio = source.width / width
    // Flip and squash the whole world above the shore in one smooth scaled
    // draw (no row aliasing), softened, then lay it into the water in thin
    // rows that drift gently sideways like slow swell.
    const top = Math.max(0, peak - height * 0.02)
    const mirror = document.createElement('canvas')
    mirror.width = source.width
    mirror.height = Math.max(1, Math.round(depth * ratio))
    const m = mirror.getContext('2d')
    if (m) {
      m.filter = `blur(${(0.9 * ratio * scale).toFixed(1)}px)`
      m.translate(0, mirror.height)
      m.scale(1, -1)
      m.drawImage(source, 0, top * ratio, source.width, (g.lakeTop - 1 - top) * ratio, 0, 0, mirror.width, mirror.height)
      for (let y = 0; y < depth; y += 1) {
        const v = y / depth
        const wobble = Math.sin(y * 0.21 + 1.3) * (0.4 + v * 2.2) + Math.sin(y * 0.67 + 0.4) * (0.3 + v * 0.8)
        const streak = 0.82 + 0.18 * Math.sin(y * 0.9 + Math.sin(y * 0.13) * 3)
        ctx.globalAlpha = palette.mirror * (1 - v * 0.55) * streak
        ctx.drawImage(mirror, 0, y * ratio, mirror.width, ratio, wobble, g.lakeTop + y, width, 1)
      }
    }
    ctx.globalAlpha = 1
    ctx.filter = 'none'
    const shade = ctx.createLinearGradient(0, g.lakeTop, 0, base)
    shade.addColorStop(0, 'rgba(0, 0, 0, 0.05)')
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.55)')
    ctx.fillStyle = shade
    ctx.fillRect(0, g.lakeTop, width, depth + 2)
    // The far shore where land meets water: one bright seam.
    ctx.fillStyle = `rgba(${palette.mist}, 0.22)`
    ctx.fillRect(0, g.lakeTop, width, 0.8)
    ctx.restore()
  }
}

const litCache = new Map<string, HTMLCanvasElement>()

function litPicture(width: number, height: number, tone: LandTone, snow: number) {
  const snowStep = snow < 0.15 ? 0 : snow < 0.6 ? 0.5 : 1
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const key = `${width}x${height}@${ratio}:${tone}:${snowStep}`
  let canvas = litCache.get(key)
  if (canvas) return canvas
  if (litCache.size > 6) litCache.clear()
  canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    renderLit(ctx, width, height, PALETTES[tone], snowStep)
  }
  litCache.set(key, canvas)
  return canvas
}

/**
 * The land as light shows it. power 0..1 fades the lit picture in; dawn
 * switches to the sunrise palette (alpenglow on the snow, the dawn sky in the
 * lake). snow 0..1 dusts the forests.
 */
export function drawDistantDepth(ctx: CanvasRenderingContext2D, width: number, height: number, power: number, dawn: LandTone | boolean = false, snow = 0, now = worldClock.now()) {
  const tone = toneOf(dawn)
  const reveal = smoothStep(clamp01(power))
  if (reveal < 0.002) return
  const picture = litPicture(width, height, tone, snow)
  ctx.save()
  ctx.globalAlpha = reveal
  ctx.drawImage(picture, 0, 0, width, height)
  drawDriftingMist(ctx, width, height, tone, now)
  ctx.restore()
}

/** Banks of mist drifting slowly through the valley and along the shore.
 * Drawn live over the cached picture, at whatever alpha the reveal is at. */
function drawDriftingMist(ctx: CanvasRenderingContext2D, width: number, height: number, tone: LandTone, now: number) {
  const g = geometryFor(width, height)
  const scale = Math.max(0.55, Math.min(1.3, height / 1080))
  const tint = PALETTES[tone].mist
  let midTop = height
  for (let x = 0; x < g.top.mid.length; x += 4) midTop = Math.min(midTop, g.top.mid[x])
  const bands: Array<[number, number, number, number]> = [
    // y, count, speed (px/s), alpha
    [midTop + (g.lakeTop - midTop) * 0.1, 7, 5, 0.1],
    [g.lakeTop - 5 * scale, 9, -3.4, 0.13],
  ]
  const span = width * 1.4
  const seconds = now / 1000
  const saved = ctx.globalAlpha
  for (let band = 0; band < bands.length; band++) {
    const [y, count, speed, alpha] = bands[band]
    for (let i = 0; i < count; i++) {
      const seed = band * 17 + i * 3.1
      const rx = (110 + seededFrac(seed + 0.4) * 190) * scale
      const ry = (6 + seededFrac(seed + 1.7) * 9) * scale
      const drift = speed * scale * (0.7 + seededFrac(seed + 2.3) * 0.6)
      const x = ((seededFrac(seed) * span + seconds * drift) % span + span) % span - width * 0.2
      const cy = y + (seededFrac(seed + 5.5) - 0.5) * 14 * scale + Math.sin(seconds * 0.05 + i) * 2 * scale
      const breathe = 0.65 + 0.35 * Math.sin(seconds * 0.07 + seed)
      ctx.save()
      ctx.translate(x, cy)
      ctx.scale(rx, ry)
      const puff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      puff.addColorStop(0, `rgba(${tint}, ${alpha * breathe})`)
      puff.addColorStop(1, `rgba(${tint}, 0)`)
      ctx.globalAlpha = saved
      ctx.fillStyle = puff
      ctx.fillRect(-1, -1, 2, 2)
      ctx.restore()
    }
  }
}

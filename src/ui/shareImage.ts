// The morning card as a picture to send someone: the night's sentence over a
// small quiet sky, with the link that opens the same world. Drawn here, in the
// page, so nothing about anyone's night leaves the device until they share it.

import type { CardPhrase, MorningCardSummary } from '../world/morningCard'
import { isSouthern, litOutline, localTimeZone, moonAt } from '../world/moon'
import { rngFor } from '../world/worldPlan'
import { formatCardTime } from './cardTime'

const WIDTH = 1080
const HEIGHT = 1350
const MARGIN = 96
const FONT = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
/** The words sit below the moon and above the hills. */
const TEXT_TOP = 380
const TEXT_BOTTOM = 1060
/** A stream of the world's randomness used only for the picture's stars and hills. */
const PICTURE_STREAM = 901

type Run = { text: string; rare: boolean }

function sentenceRuns(phrases: CardPhrase[], more: number, lead: string, capitalize: boolean): Run[] {
  const items: Run[] = phrases.map((phrase, i) => ({
    text: capitalize && i === 0 && !lead ? phrase.text.charAt(0).toUpperCase() + phrase.text.slice(1) : phrase.text,
    rare: phrase.veryRare,
  }))
  if (more > 0) items.push({ text: 'more', rare: false })
  const runs: Run[] = lead ? [{ text: lead, rare: false }] : []
  items.forEach((item, i) => {
    runs.push(item)
    const joiner = i < items.length - 2 ? ', ' : i === items.length - 2 ? ' and ' : '.'
    runs.push({ text: joiner, rare: false })
  })
  return runs
}

type Word = { text: string; rare: boolean; space: boolean }
type Line = Word[]

function wrap(ctx: CanvasRenderingContext2D, runs: Run[], maxWidth: number): Line[] {
  const words: Word[] = []
  for (const run of runs) {
    for (const piece of run.text.split(/(\s+)/)) {
      if (piece === '') continue
      words.push({ text: piece, rare: run.rare, space: /^\s+$/.test(piece) })
    }
  }
  const lines: Line[] = [[]]
  let width = 0
  for (const word of words) {
    const line = lines[lines.length - 1]
    if (word.space && line.length === 0) continue
    const w = ctx.measureText(word.text).width
    if (!word.space && width + w > maxWidth && line.length > 0) {
      while (line.length > 0 && line[line.length - 1].space) line.pop()
      lines.push([word])
      width = w
      continue
    }
    line.push(word)
    width += w
  }
  return lines.filter((line) => line.length > 0)
}

function drawLines(ctx: CanvasRenderingContext2D, lines: Line[], top: number, lineHeight: number, color: string) {
  lines.forEach((line, i) => {
    let x = MARGIN
    const y = top + i * lineHeight
    for (const word of line) {
      ctx.save()
      if (word.rare) {
        ctx.fillStyle = '#f3d2a2'
        ctx.shadowColor = 'rgba(243, 190, 120, .45)'
        ctx.shadowBlur = 22
      } else {
        ctx.fillStyle = color
      }
      ctx.fillText(word.text, x, y)
      ctx.restore()
      x += ctx.measureText(word.text).width
    }
  })
  return top + lines.length * lineHeight
}

function setSpacing(ctx: CanvasRenderingContext2D, spacing: string) {
  // Not every browser spaces canvas letters; the label still reads without it.
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = spacing
}

function drawSky(ctx: CanvasRenderingContext2D, seed: number, moonTime: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, '#040509')
  sky.addColorStop(0.62, '#0a0c13')
  sky.addColorStop(1, '#0c0d12')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  const rng = rngFor(seed, PICTURE_STREAM, 0)
  for (let i = 0; i < 260; i += 1) {
    const x = rng.next() * WIDTH
    const y = rng.next() ** 1.4 * 1080
    const bright = rng.chance(0.06)
    const r = bright ? rng.between(1.6, 2.4) : rng.between(0.6, 1.5)
    ctx.globalAlpha = bright ? rng.between(0.75, 0.95) : rng.between(0.18, 0.6)
    ctx.fillStyle = '#e9e4f2'
    if (bright) {
      ctx.shadowColor = 'rgba(220, 225, 255, .8)'
      ctx.shadowBlur = 10
    }
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
  }
  ctx.globalAlpha = 1

  // The moon, high on the right, with its glow.
  const moonX = 830
  const moonY = 230
  const glow = ctx.createRadialGradient(moonX, moonY, 30, moonX, moonY, 260)
  glow.addColorStop(0, `rgba(240, 228, 208, ${(0.05 + 0.15 * moonAt(moonTime).illumination).toFixed(3)})`)
  glow.addColorStop(1, 'rgba(240, 228, 208, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(moonX - 260, moonY - 260, 520, 520)
  // That night's real moon: a dark disc, faint earthshine, then the lit part.
  const moon = moonAt(moonTime)
  const turn = isSouthern(localTimeZone()) ? -1 : 1
  ctx.fillStyle = '#07080c'
  ctx.beginPath()
  ctx.arc(moonX, moonY, 44, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(239, 229, 212, .07)'
  ctx.fill()
  ctx.fillStyle = '#efe5d4'
  ctx.beginPath()
  litOutline(moon.phase).forEach(([x, y], i) => {
    const px = moonX + x * 44 * turn
    const py = moonY + y * 44 * turn
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.closePath()
  ctx.fill()

  // Two lines of hills, then still water.
  const hills = (base: number, height: number, color: string, phase: number) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, HEIGHT)
    for (let x = 0; x <= WIDTH; x += 12) {
      const y = base - height * (0.55 + 0.25 * Math.sin(x / 170 + phase) + 0.2 * Math.sin(x / 61 + phase * 2.3))
      ctx.lineTo(x, y)
    }
    ctx.lineTo(WIDTH, HEIGHT)
    ctx.closePath()
    ctx.fill()
  }
  hills(1150, 70, '#0e1119', rng.next() * 6)
  hills(1180, 46, '#08090d', rng.next() * 6)
  ctx.fillStyle = '#050608'
  ctx.fillRect(0, 1180, WIDTH, HEIGHT - 1180)
  const reflection = ctx.createLinearGradient(0, 1180, 0, HEIGHT)
  reflection.addColorStop(0, 'rgba(240, 228, 208, .16)')
  reflection.addColorStop(1, 'rgba(240, 228, 208, 0)')
  ctx.fillStyle = reflection
  // The moon on the water: short broken ripples, narrowing toward the viewer.
  for (let y = 1186; y < HEIGHT; y += 5) {
    const depth = (y - 1180) / (HEIGHT - 1180)
    const width = (64 - depth * 40) * (0.55 + 0.45 * Math.abs(Math.sin(y * 0.37)))
    const drift = Math.sin(y * 0.11) * 9
    ctx.fillRect(moonX - width / 2 + drift, y, width, 1.5)
  }
}

/** The card as a PNG, with the link to its world. */
export async function renderShareImage(card: MorningCardSummary, link: string, seed: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas here')
  drawSky(ctx, seed, card.to)

  ctx.textBaseline = 'alphabetic'

  const seenRuns = card.seen.length > 0 ? sentenceRuns(card.seen, card.seenMore, '', true) : null
  const keptRuns = card.keptGoing.length > 0
    ? sentenceRuns(card.keptGoing, card.keptGoingMore, 'Your world kept going while you were away: ', false)
    : null
  const stillRuns: Run[] | null = !seenRuns && !keptRuns ? [{ text: 'A still night. Nothing stirred.', rare: false }] : null
  const main = seenRuns ?? keptRuns ?? stillRuns ?? []
  const second = seenRuns ? keptRuns : null

  // The largest size that fits between the moon and the hills, then the
  // whole block (label, times, words) centred in that space.
  const maxWidth = WIDTH - MARGIN * 2
  const HEADING = 172 // label and times, down to the first line of words
  for (let size = 48; size >= 28; size -= 2) {
    const small = Math.round(size * 0.68)
    ctx.font = `400 ${size}px ${FONT}`
    const mainLines = wrap(ctx, main, maxWidth)
    ctx.font = `400 ${small}px ${FONT}`
    const secondLines = second ? wrap(ctx, second, maxWidth) : []
    const height = HEADING + mainLines.length * size * 1.45 + (secondLines.length > 0 ? 40 + secondLines.length * small * 1.55 : 0)
    if (height > TEXT_BOTTOM - TEXT_TOP && size > 28) continue
    const blockTop = Math.max(TEXT_TOP, TEXT_TOP + (TEXT_BOTTOM - TEXT_TOP - height) / 2)

    ctx.fillStyle = '#bd9476'
    ctx.font = `500 24px ${FONT}`
    setSpacing(ctx, '6px')
    ctx.fillText('WHILE YOU SLEPT', MARGIN, blockTop + 24)
    setSpacing(ctx, '0px')
    ctx.fillStyle = '#ddd5cc'
    ctx.font = `300 52px ${FONT}`
    ctx.fillText(`${formatCardTime(card.from)} – ${formatCardTime(card.to)}`, MARGIN, blockTop + 96)

    ctx.font = `400 ${size}px ${FONT}`
    const after = drawLines(ctx, mainLines, blockTop + HEADING + size * 0.2, size * 1.45, '#e9e0d5')
    if (secondLines.length > 0) {
      ctx.font = `400 ${small}px ${FONT}`
      drawLines(ctx, secondLines, after + 40, small * 1.55, '#a8a19b')
    }
    break
  }

  // The way in, on the dark water.
  ctx.fillStyle = '#bd9476'
  ctx.font = `500 24px ${FONT}`
  setSpacing(ctx, '4px')
  ctx.fillText('THIS QUIET WORLD', MARGIN, 1250)
  setSpacing(ctx, '0px')
  ctx.fillStyle = '#ddd5cc'
  ctx.font = `400 32px ${FONT}`
  ctx.fillText(link.replace(/^https?:\/\//, ''), MARGIN, 1298)

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the picture'))), 'image/png')
  })
}

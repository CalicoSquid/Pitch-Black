import { useEffect, useRef } from 'react'
import { createCanvasSurface, requestSceneFrame, cancelSceneFrame } from '../rendering/canvasBudget'
import type { Scene } from '../types'
import { clamp01, lakeTopY, seededFrac, smoothStep } from '../world/distantLandscape'
import { LIGHTNING_FLASH_EVENT } from '../world/lightningSignal'
import { skyBalloons, type Balloon } from '../world/sharedSky'
import { worldClock } from '../world/worldClock'
import { worldBaseY } from '../world/worldState'

/**
 * Paper fire balloons, each one someone else awake right now. A warm point
 * leaves the far shore (or your own bank, if it is yours), rises slowly,
 * drifts with the wind, sways when lightning cracks, and burns down to
 * nothing high up. Rain sends them home early. Drawn above the land.
 */

const FRAME_MS = 33

type Props = { scene: Scene }

export function FireBalloonLayer({ scene }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sceneRef = useRef(scene)
  useEffect(() => { sceneRef.current = scene }, [scene])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return
    const surface = createCanvasSurface(canvas, ctx, 1.35)
    let width = 0
    let height = 0
    let raf = 0
    let last = 0
    let drawn = false
    let kickAt = Number.NEGATIVE_INFINITY
    let rainSince: number | null = null

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      surface.resize(width, height)
    }
    const onFlash = () => { kickAt = worldClock.now() }

    const place = (b: Balloon, now: number) => {
      const age = now - b.born
      const p = age / b.life
      const s = Math.max(0.6, Math.min(1.3, height / 1080))
      const lakeTop = lakeTopY(width, height)
      const wind = (seededFrac(b.seed) - 0.35) * width * 0.22
      const wander = Math.sin(age * 0.00031 + b.seed) * 7 * s + Math.sin(age * 0.00087 + b.seed * 2) * 2.5 * s
      const kick = Math.max(0, 1 - (now - kickAt) / 2_600)
      const sway = Math.sin(age * 0.011 + b.seed) * kick * 4 * s
      const rise = Math.pow(clamp01(p), 0.82)
      const fromY = b.from === 'near' ? height * 0.98 : lakeTop - 1.5 * s
      const toY = height * (0.08 + seededFrac(b.seed + 4) * 0.1)
      const x = b.x * width + wind * p + wander + sway
      const y = fromY + (toY - fromY) * rise
      const size = b.from === 'near'
        ? s * (3.4 - 2.5 * Math.pow(clamp01(p), 0.6))
        : s * (1.05 - 0.3 * p)
      return { x, y, size, p, age }
    }

    const draw = (time: number) => {
      raf = requestSceneFrame(draw)
      if (time - last < FRAME_MS) return
      last = time
      const now = worldClock.now()
      const showing = sceneRef.current !== 'black'

      // Rain sends them home: they dim and sink, and the sky clears of them.
      if (sceneRef.current === 'rain') rainSince ??= now
      else rainSince = null
      const rainDim = rainSince === null ? 1 : 1 - smoothStep(clamp01((now - rainSince) / 20_000))
      if (rainDim < 0.02) skyBalloons.length = 0

      const live = skyBalloons.filter((b) => now >= b.born && now < b.born + b.life)
      if (!showing || live.length === 0) {
        if (drawn) { ctx.clearRect(0, 0, width, height); drawn = false }
        return
      }
      ctx.clearRect(0, 0, width, height)
      drawn = true
      const lakeTop = lakeTopY(width, height)
      const floor = worldBaseY(height)
      const s = Math.max(0.6, Math.min(1.3, height / 1080))

      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const b of live) {
        const { x, y: placedY, size, p, age } = place(b, now)
        const y = placedY + (1 - rainDim) * 24 * s
        const flicker = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(age * 0.013 + b.seed) * Math.sin(age * 0.0071 + b.seed * 3))
        const fadeIn = smoothStep(clamp01(age / 4_000))
        // It burns down: a last brightening, then smaller and gone.
        const fadeOut = 1 - smoothStep(clamp01((p - 0.78) / 0.22))
        const a = fadeIn * fadeOut * flicker * rainDim
        if (a < 0.01) continue

        const halo = ctx.createRadialGradient(x, y, 0, x, y, 13 * size)
        halo.addColorStop(0, `rgba(255, 158, 72, ${(0.2 * a).toFixed(3)})`)
        halo.addColorStop(0.4, `rgba(255, 128, 52, ${(0.06 * a).toFixed(3)})`)
        halo.addColorStop(1, 'rgba(255, 120, 48, 0)')
        ctx.fillStyle = halo
        ctx.fillRect(x - 13 * size, y - 13 * size, 26 * size, 26 * size)

        // The paper: a soft upright lozenge, lit from the flame below.
        const body = ctx.createLinearGradient(0, y - 2.2 * size, 0, y + 1.8 * size)
        body.addColorStop(0, `rgba(240, 150, 80, ${(0.45 * a).toFixed(3)})`)
        body.addColorStop(1, `rgba(255, 212, 140, ${(0.9 * a).toFixed(3)})`)
        ctx.fillStyle = body
        ctx.beginPath()
        ctx.ellipse(x, y, 1.45 * size, 2.05 * size, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = `rgba(255, 240, 200, ${(0.95 * a).toFixed(3)})`
        ctx.beginPath()
        ctx.arc(x, y + 1.35 * size, Math.max(0.45, 0.6 * size), 0, Math.PI * 2)
        ctx.fill()

        // Low over the water, it is doubled in the lake.
        const above = lakeTop - y
        if (above > 0 && above < height * 0.3) {
          const mirrorY = lakeTop + above * 0.9
          if (mirrorY < floor - 2) {
            const near = 1 - above / (height * 0.3)
            for (let piece = 0; piece < 3; piece++) {
              const wobble = Math.sin(now * 0.0016 + piece * 1.9 + b.seed) * (1 + piece) * s
              const ra = a * near * (0.22 - piece * 0.06)
              ctx.fillStyle = `rgba(255, 176, 96, ${ra.toFixed(3)})`
              ctx.fillRect(x - 1.6 * size + wobble, mirrorY + piece * 2 * s, 3.2 * size, Math.max(1, 0.9 * s))
            }
          }
        }
      }
      ctx.restore()
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener(LIGHTNING_FLASH_EVENT, onFlash)
    raf = requestSceneFrame(draw)
    return () => {
      cancelSceneFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener(LIGHTNING_FLASH_EVENT, onFlash)
      surface.dispose()
    }
  }, [])

  return <canvas className="scene-canvas fire-balloon-canvas" ref={canvasRef} aria-hidden="true" />
}

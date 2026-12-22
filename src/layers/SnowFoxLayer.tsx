import { useEffect, useRef } from 'react'
import { cancelSceneFrame, createCanvasSurface, requestSceneFrame } from '../rendering/canvasBudget'
import type { RareEventKind } from './RareEventLayers'
import { drawSnowFox, findFoxStage, SNOW_FOX_DURATION } from './snowFox'
import { FOX_CUES, playFoxSound, primeFoxSounds } from './snowFoxSound'

type Props = {
  id: number
  soundOn: boolean
  onComplete?: (kind: RareEventKind, id: number) => void
  /** ?test=snow-drifts&fox=1: he comes again and again. */
  repeat?: boolean
}

/** The fox in the snow: drawn over the ground, under the falling flakes. */
export function SnowFoxLayer({ id, soundOn, onComplete, repeat = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const soundRef = useRef(soundOn)
  const completeRef = useRef(onComplete)
  useEffect(() => { soundRef.current = soundOn }, [soundOn])
  useEffect(() => { completeRef.current = onComplete }, [onComplete])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const surface = createCanvasSurface(canvas, ctx, 2)
    // Which way he's going belongs to the event, so a recording and a page agree.
    const direction = (Math.imul(id, 2654435761) >>> 16) & 1 ? 1 : -1
    let raf = 0
    let disposed = false
    let startsAt = -1
    let nextCue = 0
    let lastDrawnAt = 0
    let stage: ReturnType<typeof findFoxStage> = null
    const resize = () => {
      surface.resize(window.innerWidth, window.innerHeight)
      stage = null
    }
    const draw = (time: number) => {
      if (startsAt < 0) startsAt = time + (repeat ? 3_000 : 0)
      if (time - lastDrawnAt < 15) {
        raf = requestSceneFrame(draw)
        return
      }
      lastDrawnAt = time
      const width = window.innerWidth
      const height = window.innerHeight
      const elapsed = time - startsAt
      ctx.clearRect(0, 0, width, height)
      if (elapsed >= 0) stage ??= findFoxStage(width)
      const over = elapsed >= SNOW_FOX_DURATION
      if (!repeat && (over || !stage)) {
        completeRef.current?.('snow-fox', id)
        return
      }
      if (elapsed >= 0 && !over && stage) {
        canvas.dataset.stage = `${Math.round(stage.x)},${Math.round(stage.depth)}`
        drawSnowFox(ctx, width, height, elapsed, stage, direction)
        while (nextCue < FOX_CUES.length && elapsed >= FOX_CUES[nextCue][0]) {
          const [at, sound] = FOX_CUES[nextCue]
          nextCue += 1
          if (elapsed - at < 400) playFoxSound(soundRef.current, sound, (stage.x / width) * 2 - 1, () => !disposed)
        }
      }
      if (repeat && elapsed > SNOW_FOX_DURATION + 3_000) {
        startsAt = time + 1_000
        nextCue = 0
        stage = null
      }
      raf = requestSceneFrame(draw)
    }
    primeFoxSounds(soundRef.current)
    resize()
    window.addEventListener('resize', resize)
    raf = requestSceneFrame(draw)
    return () => {
      disposed = true
      cancelSceneFrame(raf)
      window.removeEventListener('resize', resize)
      surface.dispose()
    }
  }, [id, repeat])
  return <canvas ref={canvasRef} className="scene-canvas snow-fox-canvas" aria-hidden="true" />
}

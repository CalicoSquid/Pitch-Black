import { useEffect, useRef, useState } from 'react'
import { worldClock } from '../world/worldClock'

const CHOICES = [[30, '30 min'], [60, '1 hour'], [120, '2 hours']] as const
const SHOWN_FOR = 12_000
const AFTER_CHOICE = 3_000

/**
 * Good night: the world dims, the controls go, and for a few seconds one quiet
 * question stays: should the sound fade out later? No answer means all night.
 * A tap anywhere else brings everything back.
 */
export function GoodNight({ soundOn, timerText, screenStaysOn, onTimer, onWake }: {
  soundOn: boolean
  /** "Sound fades in 42 min", or null when no timer is running. */
  timerText: string | null
  screenStaysOn: boolean
  onTimer: (minutes: number | null) => void
  onWake: () => void
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [answered, setAnswered] = useState(false)
  const [cardVisible, setCardVisible] = useState(true)

  useEffect(() => {
    const timer = worldClock.setTimeout(() => setCardVisible(false), answered ? AFTER_CHOICE : SHOWN_FOR)
    return () => worldClock.clearTimeout(timer)
  }, [answered])

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && cardRef.current?.contains(event.target)) return
      onWake()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') return
      if (event.key !== 'Escape' && event.target instanceof Node && cardRef.current?.contains(event.target)) return
      onWake()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [onWake])

  const choose = (minutes: number | null) => {
    onTimer(minutes)
    setAnswered(true)
  }

  return (
    <>
      <div className="good-night-dim" aria-hidden="true" />
      <div ref={cardRef} className={`good-night-card ${cardVisible ? 'visible' : ''}`} inert={!cardVisible} role="status">
        <p className="good-night-title">Good night</p>
        <p className="good-night-line">
          {!soundOn ? 'The sound is off' : timerText ?? (answered ? 'The sound stays all night' : 'Fade the sound out later?')}
        </p>
        {soundOn && !answered && (
          <div className="good-night-choices">
            {CHOICES.map(([minutes, label]) => (
              <button key={minutes} type="button" onClick={() => choose(minutes)}>{label}</button>
            ))}
            <button type="button" onClick={() => choose(null)}>All night</button>
          </div>
        )}
        <p className="good-night-small">{screenStaysOn ? 'The screen stays on, very dim. ' : ''}Tap to come back.</p>
      </div>
    </>
  )
}

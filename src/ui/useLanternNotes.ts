import { useCallback, useEffect, useRef, useState } from 'react'
import { introduceLantern, lanternIntroDone, markLanternIntroDone, onOtherRelease } from '../world/sharedSky'
import { worldClock } from '../world/worldClock'

/** How long the page has to be open before the first-night lantern rises. */
const INTRO_AFTER_MS = 70_000
/** The hint follows once the lantern is clearly up. */
const INTRO_HINT_AFTER_MS = 7_000
const SHOWN_FOR = 12_000

/**
 * Quiet lines about the fire lanterns, in the same place and style as the
 * meteor shower note:
 * - first night: one of your own rises by itself, then "hold the sky to send
 *   a lantern to everyone awake" (once per browser);
 * - "someone sent this up" when another person's lantern arrives (once a visit);
 * - "your lantern is still rising" when held again during the cooldown.
 */
export function useLanternNotes(active: boolean) {
  const [text, setText] = useState('')
  const [showing, setShowing] = useState(false)
  const hideTimer = useRef(0)

  const show = useCallback((words: string) => {
    worldClock.clearTimeout(hideTimer.current)
    setText(words)
    setShowing(true)
    hideTimer.current = worldClock.setTimeout(() => setShowing(false), SHOWN_FOR)
  }, [])

  useEffect(() => () => worldClock.clearTimeout(hideTimer.current), [])

  // The first-night lantern and its hint.
  useEffect(() => {
    if (!active || lanternIntroDone()) return
    let hintTimer = 0
    const introTimer = worldClock.setTimeout(() => {
      if (lanternIntroDone() || document.visibilityState !== 'visible') return
      markLanternIntroDone()
      introduceLantern()
      hintTimer = worldClock.setTimeout(() => show('hold the sky to send a lantern to everyone awake'), INTRO_HINT_AFTER_MS)
    }, INTRO_AFTER_MS)
    return () => {
      worldClock.clearTimeout(introTimer)
      worldClock.clearTimeout(hintTimer)
    }
  }, [active, show])

  // Someone else's lantern, once a visit.
  const announced = useRef(false)
  useEffect(() => {
    if (!active) return
    let timer = 0
    const off = onOtherRelease((born) => {
      if (announced.current) return
      announced.current = true
      timer = worldClock.setTimeout(() => show('someone sent this up'), Math.max(0, born - worldClock.now()) + 4_000)
    })
    return () => {
      off()
      worldClock.clearTimeout(timer)
    }
  }, [active, show])

  return { text, visible: active && showing, show }
}

import { useEffect, useState } from 'react'
import { showerAt } from '../world/meteorShowers'
import { seasonNotesAt } from '../world/seasons'
import { worldClock } from '../world/worldClock'

const DELAY = 3_000
const SHOWN_FOR = 12_000
const CHECK_EVERY = 10 * 60_000
/** Near enough the peak to say so. */
const PEAK_STRENGTH = 0.6

/** "the geminids are falling tonight" / "the geminids peak tonight" */
export function showerNoteText(time: number): string | null {
  const now = showerAt(time)
  if (!now) return null
  const name = now.shower.name.toLowerCase()
  return now.strength >= PEAK_STRENGTH ? `${name} peak tonight` : `${name} are falling tonight`
}

/** Every note due at a moment: a shower's, then the calendar's ("the sleigh is out tonight"). */
export function notesAt(time: number): string[] {
  const shower = showerNoteText(time)
  return [...(shower ? [shower] : []), ...seasonNotesAt(time)]
}

/**
 * A quiet line on a real shower's nights, or a season's, so a visitor knows what the extra
 * meteors are. Shown once per shower per visit: a few seconds after the page
 * opens, or when a shower begins while it stays open. Never in Pure Black.
 * The text stays after it hides, so it can fade out rather than vanish.
 */
export function useShowerNote(active: boolean) {
  const [text, setText] = useState('')
  const [showing, setShowing] = useState(false)
  const [shownFor] = useState(() => new Set<string>())

  useEffect(() => {
    if (!active) return
    let checkTimer = 0
    let hideTimer = 0
    const check = () => {
      // Each line once per visit; a new line (Christmas Eve's) shows again.
      const words = notesAt(worldClock.wallNow()).find((note) => !shownFor.has(note))
      if (words) {
        shownFor.add(words)
        setText(words)
        setShowing(true)
        hideTimer = worldClock.setTimeout(() => setShowing(false), SHOWN_FOR)
      }
      checkTimer = worldClock.setTimeout(check, CHECK_EVERY)
    }
    checkTimer = worldClock.setTimeout(check, DELAY)
    return () => {
      worldClock.clearTimeout(checkTimer)
      worldClock.clearTimeout(hideTimer)
      setShowing(false)
    }
  }, [active, shownFor])

  return { text, visible: active && showing }
}

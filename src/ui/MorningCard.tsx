import { Fragment, useEffect, useRef } from 'react'
import type { CardPhrase, MorningCardSummary } from '../world/morningCard'
import { formatCardTime as formatTime } from './cardTime'

function Phrases({ phrases, more, capitalize }: { phrases: CardPhrase[]; more: number; capitalize?: boolean }) {
  const items = phrases.map((phrase, i) => {
    const text = capitalize && i === 0 ? phrase.text[0].toUpperCase() + phrase.text.slice(1) : phrase.text
    // Very rare sightings glow a little.
    return phrase.veryRare ? <em key={phrase.kind} className="morning-card-rare">{text}</em> : <span key={phrase.kind}>{text}</span>
  })
  if (more > 0) items.push(<span key="more">more</span>)
  // "a, b and c"
  return <>{items.map((item, i) => <Fragment key={i}>{item}{i < items.length - 2 ? ', ' : i === items.length - 2 ? ' and ' : ''}</Fragment>)}</>
}

export function MorningCardDialog({ card, onClose }: { card: MorningCardSummary | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const open = card !== null

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const still = card !== null && card.seen.length === 0 && card.keptGoing.length === 0

  return (
    <dialog
      ref={ref}
      className="sunrise-dialog morning-card-dialog"
      aria-labelledby="morning-card-title"
      onCancel={onClose}
      onClose={onClose}
      onClick={(event) => { if (event.target === ref.current) onClose() }}
    >
      {card && (
        <>
          <header className="sunrise-dialog-header">
            <div>
              <p>WHILE YOU SLEPT</p>
              <h2 id="morning-card-title">{formatTime(card.from)} – {formatTime(card.to)}</h2>
            </div>
            <button type="button" autoFocus onClick={onClose} aria-label="Close the morning card">Close</button>
          </header>
          <div className="morning-card-body" aria-live="polite">
            {card.seen.length > 0 && (
              <p className="morning-card-seen"><Phrases phrases={card.seen} more={card.seenMore} capitalize />.</p>
            )}
            {card.keptGoing.length > 0 && (
              <p className={card.seen.length > 0 ? 'morning-card-kept' : 'morning-card-seen'}>
                Your world kept going while you were away: <Phrases phrases={card.keptGoing} more={card.keptGoingMore} />.
              </p>
            )}
            {still && <p className="morning-card-seen">A still night. Nothing stirred.</p>}
          </div>
        </>
      )}
    </dialog>
  )
}

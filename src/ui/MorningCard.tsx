import { Fragment, useEffect, useRef, useState } from 'react'
import type { CardPhrase, MorningCardSummary } from '../world/morningCard'
import type { PlannedEvent } from '../world/worldPlan'
import { formatCardTime as formatTime } from './cardTime'
import { shareMorningCard, type ShareOutcome } from './shareNight'

type Replay = ((event: PlannedEvent) => void) | null

function Phrases({ phrases, more, capitalize, onReplay }: { phrases: CardPhrase[]; more: number; capitalize?: boolean; onReplay: Replay }) {
  const items = phrases.map((phrase, i) => {
    const text = capitalize && i === 0 ? phrase.text[0].toUpperCase() + phrase.text.slice(1) : phrase.text
    // Very rare sightings glow a little.
    const words = phrase.veryRare ? <em className="morning-card-rare">{text}</em> : text
    // The fox is only a shape against deep snow, long gone by the morning.
    if (!onReplay || phrase.kind === 'snow-fox') return <span key={phrase.kind}>{words}</span>
    // An inline span rather than a <button>, which can't wrap mid-phrase: the
    // card stays one flowing sentence.
    return (
      <span
        key={phrase.kind}
        role="button"
        tabIndex={0}
        className="morning-card-phrase"
        aria-label={`See again: ${phrase.text}`}
        onClick={() => onReplay(phrase.event)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          onReplay(phrase.event)
        }}
      >
        {words}
      </span>
    )
  })
  if (more > 0) items.push(<span key="more">more</span>)
  // "a, b and c"
  return <>{items.map((item, i) => <Fragment key={i}>{item}{i < items.length - 2 ? ', ' : i === items.length - 2 ? ' and ' : ''}</Fragment>)}</>
}

const SHARE_STATUS: Record<ShareOutcome, string> = {
  shared: '',
  cancelled: '',
  'saved-and-copied': 'Picture saved. The link to your world is copied.',
  saved: 'Picture saved. The link to your world is on it.',
  failed: 'This browser couldn’t make the picture.',
}

export function MorningCardDialog({ card, onClose, onReplay }: {
  card: MorningCardSummary | null
  onClose: () => void
  /** Null while the screen can't show moments (Pure Black). */
  onReplay: Replay
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const open = card !== null
  const [share, setShare] = useState<{ card: MorningCardSummary; status: string; busy: boolean } | null>(null)
  const shareState = share?.card === card ? share : null

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const still = card !== null && card.seen.length === 0 && card.keptGoing.length === 0
  const replay: Replay = onReplay && ((event) => {
    // The card steps aside so the moment has the whole sky.
    onClose()
    onReplay(event)
  })

  const onShare = async () => {
    if (!card || shareState?.busy) return
    setShare({ card, status: '', busy: true })
    const outcome = await shareMorningCard(card)
    setShare({ card, status: SHARE_STATUS[outcome], busy: false })
  }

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
              <p className="morning-card-seen"><Phrases phrases={card.seen} more={card.seenMore} capitalize onReplay={replay} />.</p>
            )}
            {card.keptGoing.length > 0 && (
              <p className={card.seen.length > 0 ? 'morning-card-kept' : 'morning-card-seen'}>
                Your world kept going while you were away: <Phrases phrases={card.keptGoing} more={card.keptGoingMore} onReplay={replay} />.
              </p>
            )}
            {still && <p className="morning-card-seen">A still night. Nothing stirred.</p>}
          </div>
          <footer className="morning-card-footer">
            {replay && !still && <p className="morning-card-hint">Tap a moment to see it again.</p>}
            <button type="button" className="morning-card-share" onClick={onShare} disabled={shareState?.busy}>
              {shareState?.busy ? 'Making the picture…' : 'Share this night'}
            </button>
            <p className="morning-card-status" role="status">{shareState?.status}</p>
          </footer>
        </>
      )}
    </dialog>
  )
}

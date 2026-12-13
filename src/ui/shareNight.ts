import { cardSentences, type MorningCardSummary } from '../world/morningCard'
import { realClock } from '../world/worldClock'
import { getWorldPlan, nightLink } from '../world/worldSeed'
import { renderShareImage } from './shareImage'

export type ShareOutcome = 'shared' | 'cancelled' | 'saved-and-copied' | 'saved' | 'failed'

const FILE_NAME = 'while-you-slept.png'

function download(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = FILE_NAME
  document.body.append(link)
  link.click()
  link.remove()
  realClock.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Shares the card: the picture and the night link through the phone's share
 * sheet where there is one, otherwise the picture is saved and the link copied.
 */
export async function shareMorningCard(card: MorningCardSummary): Promise<ShareOutcome> {
  const plan = getWorldPlan()
  const link = nightLink(plan)
  const sentences = cardSentences(card)
  const text = `${sentences.seen ?? sentences.keptGoing ?? sentences.still}\n\nThe same night, still going: ${link}`

  let blob: Blob
  try {
    blob = await renderShareImage(card, link, plan.seed)
  } catch {
    return 'failed'
  }

  const file = new File([blob], FILE_NAME, { type: 'image/png' })
  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      // The link goes in the text: some apps drop the url field when there's a file.
      await navigator.share({ files: [file], text })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // Anything else (no permission, a share target that failed): save instead.
    }
  }

  download(blob)
  try {
    await navigator.clipboard.writeText(link)
    return 'saved-and-copied'
  } catch {
    return 'saved'
  }
}

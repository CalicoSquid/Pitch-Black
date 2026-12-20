// ?record=1: the page as a video frame. No controls, words, cursor, welcome,
// morning card or sound tap: only the world. The recorder (scripts/record.mjs)
// drives it on the manual clock, and with &sound=1 renders its sound offline
// (src/audio/recordAudio.ts).

export const recording = typeof window !== 'undefined'
  && new URLSearchParams(window.location?.search ?? '').get('record') === '1'

/** ?record=1&sound=1: the recorder also renders the sound (offline, in step with the world). */
export const recordingSound = recording && new URLSearchParams(window.location.search).get('sound') === '1'

if (recording) document.documentElement.dataset.recording = '1'

// ?embed=1: the live window on a doorway page (/rain/, /fire/...). The world
// only, like a recording, but on the real clock: no controls, words, sound or
// morning card, nothing saved, and not counted in the shared sky.
export const embedded = typeof window !== 'undefined'
  && new URLSearchParams(window.location?.search ?? '').get('embed') === '1'

if (embedded) document.documentElement.dataset.embedded = '1'

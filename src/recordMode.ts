// ?record=1: the page as a video frame. No controls, words, cursor, welcome,
// morning card or sound: only the world. The recorder (scripts/record.mjs)
// drives it on the manual clock; sound is rendered separately.

export const recording = typeof window !== 'undefined'
  && new URLSearchParams(window.location?.search ?? '').get('record') === '1'

if (recording) document.documentElement.dataset.recording = '1'

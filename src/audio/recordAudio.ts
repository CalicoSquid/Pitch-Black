// Sound for a recording (?record=1&sound=1), rendered in step with the world.
//
// The page's sound is many small Web Audio graphs (beds, filters, panned
// one-shots, thunder on its flash). Rather than copy them, a recording swaps
// the live AudioContext for an OfflineAudioContext and advances it one frame
// at a time alongside the world clock: step the world 1/30 s, render 1/30 s
// of sound. Every sound lands where it would have in a live night, and thunder
// lands on its flash, because both come from the same run.
//
// An offline context hands its audio back only at the end, and holds all of
// it in memory, so a recording is made of segments a few minutes long. Each
// one renders a short tail past its end (with nothing new starting), which the
// recorder crossfades into the next segment at a quiet moment.
//
// The recorder drives this through window.__tqwAudio (see scripts/record.mjs).

import { worldClock } from '../world/worldClock'
import { setRecordingAudioContext } from './pitchAudio'

export const RECORD_SAMPLE_RATE = 48_000
/** Seconds rendered past a segment's end, for the crossfade into the next. */
export const RECORD_TAIL_SECONDS = 4
const QUANTUM = 128 // Web Audio renders in blocks of 128 samples

type Segment = {
  context: OfflineAudioContext
  startedAt: number
  done: Promise<AudioBuffer>
}

let segment: Segment | null = null
const finished: { startedAt: number; pcm: Int16Array }[] = []

/** The offline context, always "running" to the sound code (it's paused only between frames). */
function asLiveContext(context: OfflineAudioContext): AudioContext {
  return new Proxy(context, {
    get(target, property) {
      if (property === 'state') return target.state === 'closed' ? 'closed' : 'running'
      if (property === 'resume' || property === 'suspend' || property === 'close') return () => Promise.resolve()
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  }) as unknown as AudioContext
}

const toQuantum = (seconds: number) => Math.ceil((seconds * RECORD_SAMPLE_RATE) / QUANTUM) * QUANTUM / RECORD_SAMPLE_RATE

async function renderTo(context: OfflineAudioContext, seconds: number) {
  const target = toQuantum(seconds)
  if (target <= context.currentTime) return
  const reached = context.suspend(target)
  void context.resume()
  await reached
}

/** Start a segment at the world's current moment, long enough for `seconds` plus the tail. */
async function begin(seconds: number) {
  if (segment) await end()
  const length = Math.ceil((seconds + RECORD_TAIL_SECONDS) * RECORD_SAMPLE_RATE)
  const context = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: RECORD_SAMPLE_RATE })
  // Pause on the first block, then start: from here it renders only when told.
  const firstBlock = context.suspend(QUANTUM / RECORD_SAMPLE_RATE)
  const done = context.startRendering()
  await firstBlock
  segment = { context, startedAt: worldClock.wallNow(), done }
  setRecordingAudioContext(asLiveContext(context))
}

/** Render sound up to the world's current moment. */
async function advance() {
  if (!segment) return
  const seconds = (worldClock.wallNow() - segment.startedAt) / 1000
  const last = (segment.context.length - QUANTUM) / RECORD_SAMPLE_RATE
  await renderTo(segment.context, Math.min(seconds, last))
}

/** Finish the segment: render its tail with nothing new starting, and keep it as 16-bit PCM. */
async function end() {
  const current = segment
  if (!current) return
  segment = null
  setRecordingAudioContext(null)
  void current.context.resume()
  const buffer = await current.done
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  const pcm = new Int16Array(buffer.length * 2)
  for (let i = 0; i < buffer.length; i += 1) {
    pcm[i * 2] = Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767)))
    pcm[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767)))
  }
  finished.push({ startedAt: current.startedAt, pcm })
}

/** Hand a finished segment to the recorder, a piece at a time (base64 of little-endian 16-bit stereo). */
function take(maxBytes = 8 * 1024 * 1024) {
  const next = finished[0]
  if (!next) return null
  const bytes = new Uint8Array(next.pcm.buffer, next.pcm.byteOffset, next.pcm.byteLength)
  const piece = bytes.subarray(0, maxBytes)
  let binary = ''
  for (let i = 0; i < piece.length; i += 0x8000) binary += String.fromCharCode(...piece.subarray(i, i + 0x8000))
  const rest = next.pcm.subarray(piece.length / 2)
  const startedAt = next.startedAt
  if (rest.length === 0) finished.shift()
  else finished[0] = { startedAt, pcm: rest }
  return { startedAt, base64: btoa(binary), last: rest.length === 0 }
}

export function installRecordingAudio() {
  ;(window as Window & { __tqwAudio?: unknown }).__tqwAudio = { begin, advance, end, take, sampleRate: RECORD_SAMPLE_RATE, tailSeconds: RECORD_TAIL_SECONDS }
}

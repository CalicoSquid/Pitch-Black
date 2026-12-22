import { loadPitchAudioAsset } from '../audio/audioAssets'
import { getPitchAudio, getPitchAudioTransientGeneration, getPitchAudioTransientOutput } from '../audio/pitchAudio'

/** The fox's sounds, slices of one file (see AUDIO_SOURCES.md). Rename the file if the offsets change. */
export const FOX_SOUND_FILE = 'fox-el-v1.mp3'

const FOX_SOUNDS = {
  paws: { offset: 0, duration: 3.2, gain: 0.16 },
  fwump: { offset: 3.6, duration: 1.1, gain: 0.3 },
  shake: { offset: 5.1, duration: 0.62, gain: 0.2 },
  sneeze: { offset: 6.15, duration: 0.55, gain: 0.2 },
} as const
type FoxSound = keyof typeof FOX_SOUNDS

/** When each one plays, ms into the event (timed to drawSnowFox). */
export const FOX_CUES: readonly (readonly [number, FoxSound])[] = [
  [2_300, 'paws'], [11_300, 'fwump'], [15_220, 'shake'], [16_130, 'sneeze'], [20_300, 'paws'],
]

export function primeFoxSounds(soundOn: boolean) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (ac) void loadPitchAudioAsset(ac, FOX_SOUND_FILE).catch(() => undefined)
}

/** `pan`: where he is, -1 (left) .. 1 (right). If the file can't load he's simply silent. */
export function playFoxSound(soundOn: boolean, name: FoxSound, pan: number, isCurrent: () => boolean) {
  if (!soundOn) return
  const ac = getPitchAudio()
  if (!ac) return
  const generation = getPitchAudioTransientGeneration()
  void loadPitchAudioAsset(ac, FOX_SOUND_FILE)
    .then((buffer) => {
      if (ac.state !== 'running' || !isCurrent() || generation !== getPitchAudioTransientGeneration()) return
      const { offset, duration, gain: level } = FOX_SOUNDS[name]
      const source = ac.createBufferSource()
      const gain = ac.createGain()
      const panner = ac.createStereoPanner()
      source.buffer = buffer
      const now = ac.currentTime
      const swell = name === 'paws' ? 0.9 : 0.02
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(level, now + swell)
      gain.gain.setValueAtTime(level, now + duration - swell * 0.9)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
      panner.pan.value = Math.max(-0.6, Math.min(0.6, pan * 0.6))
      source.connect(gain).connect(panner).connect(getPitchAudioTransientOutput(ac))
      source.onended = () => {
        for (const node of [source, gain, panner]) {
          try { node.disconnect() } catch { /* harmless */ }
        }
      }
      source.start(now, offset, duration)
    })
    .catch(() => undefined)
}

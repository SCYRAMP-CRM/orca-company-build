// Short Web Audio tone patterns, one per cue: 80-180 ms, low gain, no asset files.
import type { VoiceCue, VoiceCuePlayer } from '../../contracts-speech'
import { acquirePlaybackContext, releasePlaybackContext } from '../audio/playback-context'

type CueNote = { hz: number; atMs: number; ms: number; wave?: OscillatorType }

const PEAK_GAIN = 0.07
const EDGE_S = 0.006

export const CUE_PATTERNS: Readonly<Record<VoiceCue, readonly CueNote[]>> = {
  // Rising pair: voice mode is on.
  'session-start': [
    { hz: 660, atMs: 0, ms: 60 },
    { hz: 990, atMs: 70, ms: 80 }
  ],
  // One soft high blip: the words were taken.
  heard: [{ hz: 1046, atMs: 0, ms: 80 }],
  // Low double tick: still working.
  working: [
    { hz: 523, atMs: 0, ms: 40, wave: 'triangle' },
    { hz: 523, atMs: 80, ms: 40, wave: 'triangle' }
  ],
  // Three rising notes: something needs the user.
  attention: [
    { hz: 880, atMs: 0, ms: 50 },
    { hz: 1175, atMs: 60, ms: 50 },
    { hz: 1397, atMs: 120, ms: 60 }
  ],
  // Dull falling pair: nothing was understood.
  'not-heard': [
    { hz: 587, atMs: 0, ms: 60, wave: 'triangle' },
    { hz: 440, atMs: 70, ms: 70, wave: 'triangle' }
  ],
  // Falling pair, the start in reverse: voice mode is off.
  'session-end': [
    { hz: 990, atMs: 0, ms: 60 },
    { hz: 660, atMs: 70, ms: 90 }
  ],
  // Low buzz: something failed.
  error: [
    { hz: 247, atMs: 0, ms: 70, wave: 'square' },
    { hz: 220, atMs: 90, ms: 80, wave: 'square' }
  ]
}

function playNote(context: AudioContext, note: CueNote, startS: number): void {
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  const wave = note.wave ?? 'sine'
  // A square wave carries far more energy at the same peak: halve it.
  const peak = wave === 'square' ? PEAK_GAIN / 2 : PEAK_GAIN
  const from = startS + note.atMs / 1000
  const to = from + note.ms / 1000
  oscillator.type = wave
  oscillator.frequency.value = note.hz
  gain.gain.setValueAtTime(0, from)
  gain.gain.linearRampToValueAtTime(peak, from + EDGE_S)
  gain.gain.setValueAtTime(peak, to - EDGE_S)
  gain.gain.linearRampToValueAtTime(0, to)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start(from)
  oscillator.stop(to + 0.01)
  oscillator.onended = () => {
    oscillator.disconnect()
    gain.disconnect()
  }
}

/** Creates (or resumes) the playback AudioContext synchronously: call it inside the click. */
export function createWebAudioCuePlayer(): VoiceCuePlayer {
  let context = acquirePlaybackContext()
  let lastEndS = 0
  return {
    play(cue) {
      if (!context || context.state === 'closed') {
        return
      }
      if (context.state === 'suspended') {
        void context.resume().catch(() => undefined)
      }
      const startS = context.currentTime + 0.01
      for (const note of CUE_PATTERNS[cue]) {
        playNote(context, note, startS)
        lastEndS = Math.max(lastEndS, startS + (note.atMs + note.ms) / 1000)
      }
    },
    dispose() {
      const releasing = context
      context = null
      if (!releasing) {
        return
      }
      // A cue played just before (session-end, error) finishes before the context closes.
      const remainingMs = Math.max(0, (lastEndS - releasing.currentTime) * 1000)
      setTimeout(() => releasePlaybackContext(releasing), Math.ceil(remainingMs) + 50)
    }
  }
}

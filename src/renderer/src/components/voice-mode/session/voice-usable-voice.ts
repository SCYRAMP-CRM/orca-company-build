// Shared brief 3.1 rule 7, speak language: a language counts as having a voice only when the
// speaker can open one there without a pick (an on-device voice) or the user picked one of its
// voices. A language with only cloud voices falls back to English too (review MAJ-20).
import type { TtsVoice } from '../contracts-speech'

export function selectedVoice(
  voices: readonly TtsVoice[],
  chosenVoiceId: string | null
): TtsVoice | undefined {
  return (
    voices.find((voice) => voice.id === chosenVoiceId) ??
    voices.find((voice) => voice.processing === 'on-device')
  )
}

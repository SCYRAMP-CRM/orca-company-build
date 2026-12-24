import type { TtsVoice } from '../../contracts-speech'

export type SynthesisVoiceLike = Pick<
  SpeechSynthesisVoice,
  'name' | 'lang' | 'localService' | 'voiceURI' | 'default'
>

const NATURAL_NAME = /\b(Natural|Online|Neural|Enhanced|Premium)\b/i
export const GOOGLE_UK_MALE = 'Google UK English Male'

function browserVoiceId(voice: SynthesisVoiceLike): string {
  return voice.name === GOOGLE_UK_MALE && sameTag(voice.lang, 'en-GB')
    ? GOOGLE_UK_MALE
    : voice.voiceURI
}

export function isNaturalVoice(voice: SynthesisVoiceLike): boolean {
  return NATURAL_NAME.test(voice.name)
}

export function toTtsVoice(voice: SynthesisVoiceLike): TtsVoice {
  return {
    id: browserVoiceId(voice),
    label: voice.name,
    lang: voice.lang,
    natural: isNaturalVoice(voice),
    processing: voice.localService ? 'on-device' : 'cloud'
  }
}

function primary(tag: string): string {
  return tag.toLowerCase().replace('_', '-').split('-')[0] ?? ''
}

function sameTag(left: string, right: string): boolean {
  return left.toLowerCase().replace('_', '-') === right.toLowerCase().replace('_', '-')
}

/** Keep the preferred English voice easy to find, then rank by quality, locale and locality. */
export function rankVoices<T extends SynthesisVoiceLike>(voices: readonly T[], lang: string): T[] {
  const wanted = primary(lang)
  const score = (voice: T): number[] => [
    browserVoiceId(voice) === GOOGLE_UK_MALE ? 0 : 1,
    isNaturalVoice(voice) ? 0 : 1,
    sameTag(voice.lang, lang) ? 0 : 1,
    voice.localService ? 0 : 1,
    voice.default ? 0 : 1
  ]
  return voices
    .filter((voice) => primary(voice.lang) === wanted)
    .map((voice) => ({ voice, rank: score(voice) }))
    .sort((left, right) => {
      for (let index = 0; index < left.rank.length; index += 1) {
        const difference = (left.rank[index] ?? 0) - (right.rank[index] ?? 0)
        if (difference !== 0) {
          return difference
        }
      }
      return left.voice.name.localeCompare(right.voice.name)
    })
    .map(({ voice }) => voice)
}

/** The voice used when none was chosen: never a cloud voice. */
export function bestOnDeviceVoice<T extends SynthesisVoiceLike>(
  voices: readonly T[],
  lang: string
): T | null {
  return rankVoices(voices, lang).find((voice) => voice.localService) ?? null
}

/** Resolve the preference here. The engine checks cloud consent before speaking. */
export function pickVoice<T extends SynthesisVoiceLike>(
  voices: readonly T[],
  voiceId: string | null,
  lang: string
): T | null {
  const chosen =
    voiceId === null
      ? null
      : voices.find(
          (voice) =>
            (voice.voiceURI === voiceId || browserVoiceId(voice) === voiceId) &&
            primary(voice.lang) === primary(lang)
        )
  return chosen ?? bestOnDeviceVoice(voices, lang)
}

/** For the one retry after a voice failed to start: the browser's default local voice. */
export function fallbackLocalVoice<T extends SynthesisVoiceLike>(
  voices: readonly T[],
  lang: string
): T | null {
  return (
    voices.find((voice) => voice.default && voice.localService) ??
    bestOnDeviceVoice(voices, lang) ??
    voices.find((voice) => voice.localService) ??
    null
  )
}

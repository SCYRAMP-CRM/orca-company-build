// The part of the Web Speech recognition API this engine uses, typed here because browsers ship
// it prefixed, partly, or not at all.
import type { VoiceError } from '../../contracts'

export type RecognitionAlternative = { readonly transcript: string }
export type RecognitionResult = {
  readonly isFinal: boolean
  readonly length: number
  readonly [index: number]: RecognitionAlternative | undefined
}
export type RecognitionResultList = {
  readonly length: number
  readonly [index: number]: RecognitionResult | undefined
}
export type RecognitionResultEvent = { readonly results: RecognitionResultList }
export type RecognitionErrorEvent = { readonly error: string }

export type Recognition = {
  continuous: boolean
  interimResults: boolean
  lang: string
  processLocally?: boolean
  onstart: (() => void) | null
  onaudiostart: (() => void) | null
  onresult: ((event: RecognitionResultEvent) => void) | null
  onerror: ((event: RecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  /** Chrome 139+ also takes a MediaStreamTrack; older browsers ignore the argument. */
  start(track?: MediaStreamTrack): void
  abort(): void
}

export type RecognitionAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

export type RecognitionConstructor = {
  new (): Recognition
  install?: (options: { langs: string[]; processLocally: boolean }) => Promise<boolean>
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>
}

function isRecognitionConstructor(value: unknown): value is RecognitionConstructor {
  return typeof value === 'function'
}

export function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') {
    return null
  }
  const candidate: unknown =
    Reflect.get(window, 'SpeechRecognition') ?? Reflect.get(window, 'webkitSpeechRecognition')
  return isRecognitionConstructor(candidate) ? candidate : null
}

export function resultViews(list: RecognitionResultList): { text: string; final: boolean }[] {
  const views: { text: string; final: boolean }[] = []
  for (let index = 0; index < list.length; index += 1) {
    const result = list[index]
    views.push({ text: result?.[0]?.transcript ?? '', final: result?.isFinal ?? false })
  }
  return views
}

/** `null`: not an error (`no-speech`, `aborted`). `fatal`: retrying cannot help. */
export function recognitionError(
  code: string,
  secureContext: boolean
): { error: VoiceError; fatal: boolean } | null {
  switch (code) {
    case 'no-speech':
    case 'aborted':
      return null
    case 'not-allowed':
      return {
        error: { code: secureContext ? 'mic-denied' : 'insecure-context' },
        fatal: true
      }
    case 'audio-capture':
      return { error: { code: 'mic-missing' }, fatal: true }
    default:
      // network, service-not-allowed, language-not-supported, bad-grammar, phrases-not-supported
      return { error: { code: 'stt-failed', detail: code }, fatal: false }
  }
}

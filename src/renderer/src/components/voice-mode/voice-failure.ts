import type { VoiceError, VoiceErrorCode } from './contracts'

/** The only thing a voice-mode part throws or rejects with. `message` never carries `detail`. */
export class VoiceFailure extends Error {
  readonly voiceError: VoiceError

  constructor(code: VoiceErrorCode, detail?: string) {
    super(`voice-mode: ${code}`)
    this.name = 'VoiceFailure'
    this.voiceError = detail === undefined ? { code } : { code, detail }
  }
}

/** Anything that is not a `VoiceFailure` reads as `unknown`: its own text may hold a secret. */
export function toVoiceError(thrown: unknown): VoiceError {
  return thrown instanceof VoiceFailure ? thrown.voiceError : { code: 'unknown' }
}

// Maps API failures to voice error codes. A detail never holds request, header or body text.
import { VoiceFailure } from '../../voice-failure'

export function failureForStatus(status: number): VoiceFailure {
  if (status === 401 || status === 403) {
    return new VoiceFailure('layer-auth', `http-${status}`)
  }
  if (status === 429 || status === 529) {
    return new VoiceFailure('layer-rate-limited', `http-${status}`)
  }
  return new VoiceFailure('layer-failed', `http-${status}`)
}

/** An `error` event inside a stream: classified by its type only. */
export function failureForStreamError(errorType: unknown): VoiceFailure {
  switch (errorType) {
    case 'authentication_error':
    case 'permission_error':
      return new VoiceFailure('layer-auth', 'stream-error')
    case 'rate_limit_error':
    case 'overloaded_error':
      return new VoiceFailure('layer-rate-limited', 'stream-error')
    default:
      return new VoiceFailure('layer-failed', 'stream-error')
  }
}

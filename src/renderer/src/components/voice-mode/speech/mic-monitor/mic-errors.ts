import { VoiceFailure } from '../../voice-failure'

/** getUserMedia rejections as voice-mode codes; every one is fatal for the session. */
export function microphoneFailure(error: unknown, secureContext: boolean): VoiceFailure {
  if (error instanceof VoiceFailure) {
    return error
  }
  const name =
    typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new VoiceFailure(secureContext ? 'mic-denied' : 'insecure-context')
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new VoiceFailure('mic-missing', name)
    case 'NotReadableError':
    case 'AbortError':
      return new VoiceFailure('mic-busy', name)
    default:
      return new VoiceFailure('mic-missing', name || 'getUserMedia failed')
  }
}

// Shared brief 3.6: which codes end the session, and when recoverable failures stop being so.
import type { VoiceError, VoiceErrorCode } from '../contracts'

const FATAL_CODES: ReadonlySet<VoiceErrorCode> = new Set<VoiceErrorCode>([
  'insecure-context',
  'mic-denied',
  'mic-missing',
  'mic-busy',
  'stt-unavailable',
  'tts-unavailable',
  'layer-not-configured',
  'layer-notice-required',
  'cross-provider-notice-required',
  'cloud-speech-notice-required',
  'layer-auth',
  'active-elsewhere',
  'chat-unavailable',
  'chat-not-started'
])

export function isFatalVoiceError(error: VoiceError): boolean {
  return FATAL_CODES.has(error.code)
}

const STREAK_LIMIT = 3
const PAIR_WINDOW_MS = 30_000

/** Three recoverable failures in a row, or two within 30 s, end the session. */
export type VoiceFailureStreak = {
  /** True when this failure ends the session. */
  fail(nowMs: number): boolean
  succeed(): void
}

export function createVoiceFailureStreak(): VoiceFailureStreak {
  let inRow = 0
  let lastFailureAt: number | null = null
  return {
    fail(nowMs) {
      inRow += 1
      const pair = lastFailureAt !== null && nowMs - lastFailureAt <= PAIR_WINDOW_MS
      lastFailureAt = nowMs
      return inRow >= STREAK_LIMIT || pair
    },
    succeed() {
      inRow = 0
    }
  }
}

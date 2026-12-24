// Shared brief 3.3: which request revisions the core read out, and when. An answer counts only for
// an utterance that started at or after `presentedAtMs` (no margin), within 120 s.

const ENTRY_MAX_AGE_MS = 120_000

export type PresentedCheck = 'ok' | 'not-read-out' | 'request-changed'

export type PresentedLedger = {
  record(requestId: string, revision: number, presentedAtMs: number): void
  check(
    request: { requestId: string; revision: number },
    utteranceStartedAtMs: number,
    nowMs: number
  ): PresentedCheck
  /** For `pending.presented` in context: same revision, read before the utterance began. */
  presented(
    request: { requestId: string; revision: number },
    utteranceStartedAtMs: number | null
  ): boolean
  clear(): void
}

export function createPresentedLedger(): PresentedLedger {
  const entries = new Map<string, { revision: number; presentedAtMs: number }>()
  return {
    record(requestId, revision, presentedAtMs) {
      entries.set(requestId, { revision, presentedAtMs })
    },
    check(request, utteranceStartedAtMs, nowMs) {
      const entry = entries.get(request.requestId)
      if (!entry) {
        return 'not-read-out'
      }
      if (entry.revision !== request.revision) {
        return 'request-changed'
      }
      if (
        utteranceStartedAtMs < entry.presentedAtMs ||
        nowMs - entry.presentedAtMs > ENTRY_MAX_AGE_MS
      ) {
        return 'not-read-out'
      }
      return 'ok'
    },
    presented(request, utteranceStartedAtMs) {
      const entry = entries.get(request.requestId)
      return (
        entry !== undefined &&
        entry.revision === request.revision &&
        (utteranceStartedAtMs === null || utteranceStartedAtMs >= entry.presentedAtMs)
      )
    },
    clear() {
      entries.clear()
    }
  }
}

import type { BotLookAroundStore } from './bot-look-around-store'
import type { ReadOnlySessionMode } from './bot-look-around-policy'

// Only the dedicated CRM process calls this, before starting any host services.
let repliesOnly = false
export function restrictBotHostToReplies(): void {
  repliesOnly = true
}

export function botReadOnlyMode(
  store: Pick<BotLookAroundStore, 'botOfLook' | 'botOfTidyUp'>,
  sessionId: string
): ReadOnlySessionMode | null {
  if (repliesOnly) {
    return 'reply-only'
  }
  if (store.botOfLook(sessionId) !== null) {
    return 'look-around'
  }
  return store.botOfTidyUp(sessionId) !== null ? 'reply-only' : null
}

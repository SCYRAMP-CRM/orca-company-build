import type { AgentChatMessage } from '../../../../shared/agents/agents-contract'

export const CHAT_POLL_MS = 2000
export const CHAT_PAGE = 100

let pollMs = CHAT_POLL_MS
/** The refresh interval while the agent runs (2 s); tests shorten it. */
export const chatPollMs = (): number => pollMs
export function setChatPollMsForTests(ms: number): void {
  pollMs = ms
}
const DRAFT_PREFIX = 'orca-agents-chatdraft:'

/**
 * Adds `incoming` to `known`, keeping arrival order and never listing a message twice (a poll that repeats the last
 * row, or a read that overlaps the one before, must not duplicate it).
 */
export function mergeChatMessages(
  known: AgentChatMessage[],
  incoming: readonly AgentChatMessage[]
): AgentChatMessage[] {
  const seen = new Set(known.map((message) => message.id))
  const added = incoming.filter((message) => {
    if (seen.has(message.id)) {
      return false
    }
    seen.add(message.id)
    return true
  })
  return added.length === 0 ? known : [...known, ...added]
}

/** A draft belongs to one person and one chat; a different person or chat never sees it. */
export function chatDraftKey(userId: string, chatId: string): string {
  return `${DRAFT_PREFIX}${userId}:${chatId}`
}

export function readChatDraft(key: string): string {
  try {
    return window.sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

export function writeChatDraft(key: string, text: string): void {
  try {
    if (text) {
      window.sessionStorage.setItem(key, text)
    } else {
      window.sessionStorage.removeItem(key)
    }
  } catch {
    // A blocked store only loses the draft on reload.
  }
}

/** Removes every chat draft kept in this browser (when access ends, nothing of a chat is left behind). */
export function clearChatDrafts(): void {
  try {
    for (const key of Object.keys(window.sessionStorage)) {
      if (key.startsWith(DRAFT_PREFIX)) {
        window.sessionStorage.removeItem(key)
      }
    }
  } catch {
    // Nothing to clear when the store is blocked.
  }
}

/**
 * One request key per logical send: the same text keeps its key across a retry (a lost reply never sends twice),
 * and different text gets a new one.
 */
export function createSendKeys(makeKey: () => string): {
  keyFor: (text: string) => string
  done: () => void
} {
  let pending: { text: string; key: string } | null = null
  return {
    keyFor: (text) => {
      if (!pending || pending.text !== text) {
        pending = { text, key: makeKey() }
      }
      return pending.key
    },
    done: () => {
      pending = null
    }
  }
}

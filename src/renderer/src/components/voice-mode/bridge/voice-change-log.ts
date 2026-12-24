// A short log of what the chat gained, keyed by revision: one plain line per message, reply, tool
// step or request edge. `changes(since)` is complete or null, never shortened: a shortened list
// would make a brain believe it is current.

export const VOICE_CHANGES_MAX_CHARS = 2_000
const KEPT_LINES = 200

type Entry = { revision: number; line: string }

export type VoiceChangeLog = {
  revision(): number
  add(line: string): void
  changes(since: number | undefined): string | null
  /** The chat was rewound or re-minted: every earlier revision is unusable. */
  reset(): void
}

export function createVoiceChangeLog(): VoiceChangeLog {
  let revision = 0
  // Lines after `floor` are all kept; asking from before it cannot be answered.
  let floor = 0
  let entries: Entry[] = []
  return {
    revision: () => revision,
    add(line) {
      revision += 1
      entries.push({ revision, line })
      if (entries.length > KEPT_LINES) {
        const dropped = entries.length - KEPT_LINES
        floor = entries[dropped - 1].revision
        entries = entries.slice(dropped)
      }
    },
    changes(since) {
      if (since === undefined || !Number.isInteger(since) || since < floor || since > revision) {
        return null
      }
      const lines = entries.filter((entry) => entry.revision > since).map((entry) => entry.line)
      const text = lines.join('\n')
      return text.length > VOICE_CHANGES_MAX_CHARS ? null : text
    },
    reset() {
      revision += 1
      floor = revision
      entries = []
    }
  }
}

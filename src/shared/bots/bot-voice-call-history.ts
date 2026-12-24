import type { RuntimeClientTarget } from '../remote-runtime/host-catalog/runtime-client-target'
import type { FleetBotRef } from './bot-fleet-routing'

export type VoiceCallDestination = {
  sessionId: string
  target: RuntimeClientTarget
  agent: string
  worktreeId: string
  tabId: string
  bot?: FleetBotRef
}

export type VoiceCallEvent = {
  id: string
  atMs: number
  destination: VoiceCallDestination
} & (
  | { kind: 'user' | 'assistant'; text: string }
  | { kind: 'transfer'; from: FleetBotRef | null; to: FleetBotRef; name: string }
)

export type VoiceCallRecord = {
  version: 1
  id: string
  ownerScope: string
  startedAtMs: number
  endedAtMs: number | null
  destination: VoiceCallDestination
  events: VoiceCallEvent[]
}

const SENSITIVE =
  /\b(?:password|passphrase|secret|private key|api key|access token|refresh token|credential|bearer)\b|\b(?:sk-[\w-]{12,}|ghp_[\w]{12,}|dcap_[\w-]+|AKIA[A-Z0-9]{16})\b|orca:\/\/pair|#pairing=|-----BEGIN|[A-Za-z0-9+/_=-]{48,}/iu

/** Store only short, final spoken text; uncertain credential-bearing lines are omitted. */
export function safeVoiceCallText(text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean && clean.length <= 600 && !SENSITIVE.test(clean) ? clean : null
}

/** Idempotent append; a revised final utterance updates its one event instead of duplicating it. */
export function recordVoiceCallEvent(
  record: VoiceCallRecord,
  event: VoiceCallEvent
): VoiceCallRecord {
  const existing = record.events.findIndex((entry) => entry.id === event.id)
  if (existing !== -1) {
    if (record.events[existing].kind !== 'user' || event.kind !== 'user') {
      return record
    }
    const events = record.events.slice()
    events[existing] = event
    return { ...record, events }
  }
  return { ...record, events: [...record.events, event].slice(-300) }
}

/** A hidden or revoked destination contributes no text, name or search hit. */
export function visibleVoiceCall(
  record: VoiceCallRecord,
  canRead: (destination: VoiceCallDestination) => boolean
): VoiceCallRecord | null {
  const events = record.events
    .filter((event) => canRead(event.destination))
    .map((event) => (event.kind === 'transfer' ? { ...event, from: null } : event))
  const destination =
    events.at(-1)?.destination ?? (canRead(record.destination) ? record.destination : null)
  return destination ? { ...record, destination, events } : null
}

export function lastVisibleVoiceCallDestination(
  record: VoiceCallRecord
): VoiceCallDestination | null {
  return record.events.at(-1)?.destination ?? record.destination
}

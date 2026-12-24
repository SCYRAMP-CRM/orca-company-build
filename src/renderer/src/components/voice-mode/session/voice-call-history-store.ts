import type {
  VoiceCallDestination,
  VoiceCallEvent,
  VoiceCallRecord
} from '../../../../../shared/bots/bot-voice-call-history'
import {
  recordVoiceCallEvent,
  visibleVoiceCall
} from '../../../../../shared/bots/bot-voice-call-history'
import type { VoiceStorage } from './voice-local-storage'
import { browserVoiceStorage } from './voice-local-storage'
import { signedInOrcaAccount } from '@/lib/signed-in-orca-account'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'

const KEY = 'orca.voiceMode.callHistory.v1'
const MAX_CALLS = 40

function isDestination(value: unknown): value is VoiceCallDestination {
  const target = value && typeof value === 'object' && 'target' in value ? value.target : null
  const validTarget =
    !!target &&
    typeof target === 'object' &&
    'kind' in target &&
    (target.kind === 'local' ||
      (target.kind === 'environment' &&
        'environmentId' in target &&
        typeof target.environmentId === 'string'))
  const bot = value && typeof value === 'object' && 'bot' in value ? value.bot : undefined
  const validBot =
    bot === undefined ||
    (!!bot &&
      typeof bot === 'object' &&
      'hostId' in bot &&
      typeof bot.hostId === 'string' &&
      'id' in bot &&
      typeof bot.id === 'string')
  return (
    !!value &&
    typeof value === 'object' &&
    'sessionId' in value &&
    typeof value.sessionId === 'string' &&
    'worktreeId' in value &&
    typeof value.worktreeId === 'string' &&
    'tabId' in value &&
    typeof value.tabId === 'string' &&
    'agent' in value &&
    typeof value.agent === 'string' &&
    validTarget &&
    validBot
  )
}

function isEvent(value: unknown): value is VoiceCallEvent {
  if (
    !value ||
    typeof value !== 'object' ||
    !('kind' in value) ||
    !('id' in value) ||
    !('atMs' in value) ||
    !('destination' in value)
  ) {
    return false
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.atMs !== 'number' ||
    !isDestination(value.destination)
  ) {
    return false
  }
  return value.kind === 'user' || value.kind === 'assistant'
    ? 'text' in value && typeof value.text === 'string' && value.text.length <= 600
    : value.kind === 'transfer' && 'name' in value && typeof value.name === 'string'
}

function readRecords(storage: VoiceStorage): VoiceCallRecord[] {
  try {
    const parsed: unknown = JSON.parse(storage.read(KEY) ?? '[]')
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed
      .filter(
        (value): value is VoiceCallRecord =>
          !!value &&
          typeof value === 'object' &&
          value.version === 1 &&
          typeof value.id === 'string' &&
          typeof value.ownerScope === 'string' &&
          typeof value.startedAtMs === 'number' &&
          (value.endedAtMs === null || typeof value.endedAtMs === 'number') &&
          isDestination(value.destination) &&
          Array.isArray(value.events) &&
          value.events.length <= 300 &&
          value.events.every(isEvent)
      )
      .slice(-MAX_CALLS)
  } catch {
    return []
  }
}

export type VoiceCallHistoryStore = ReturnType<typeof createVoiceCallHistoryStore>

export function createVoiceCallHistoryStore(storage: VoiceStorage, scope: () => string) {
  const current = (): VoiceCallRecord[] =>
    readRecords(storage).filter((record) => record.ownerScope === scope())
  const write = (records: VoiceCallRecord[]): void => {
    const otherScopes = readRecords(storage).filter((record) => record.ownerScope !== scope())
    storage.write(KEY, JSON.stringify([...otherScopes, ...records].slice(-MAX_CALLS)))
  }
  return {
    begin(
      destination: VoiceCallDestination,
      atMs: number,
      callId = createNonSecureContextUuid()
    ): VoiceCallRecord {
      const records = current()
      const prior = records.find((record) => record.id === callId)
      if (prior) {
        const reopened = { ...prior, endedAtMs: null, destination }
        write(records.map((record) => (record.id === callId ? reopened : record)))
        return reopened
      }
      const record: VoiceCallRecord = {
        version: 1,
        id: callId,
        ownerScope: scope(),
        startedAtMs: atMs,
        endedAtMs: null,
        destination,
        events: []
      }
      write([...records, record])
      return record
    },
    append(callId: string, event: VoiceCallEvent): void {
      const records = current()
      const index = records.findIndex((record) => record.id === callId)
      if (index === -1) {
        return
      }
      const updated = recordVoiceCallEvent(records[index], event)
      if (updated === records[index]) {
        return
      }
      records[index] = { ...updated, destination: event.destination }
      write(records)
    },
    end(callId: string, atMs: number): void {
      const records = current()
      const index = records.findIndex((record) => record.id === callId)
      if (index === -1) {
        return
      }
      records[index] = { ...records[index], endedAtMs: atMs }
      write(records)
    },
    get(
      callId: string,
      canRead: (destination: VoiceCallDestination) => boolean
    ): VoiceCallRecord | null {
      const record = current().find((entry) => entry.id === callId)
      return record ? visibleVoiceCall(record, canRead) : null
    },
    list(canRead: (destination: VoiceCallDestination) => boolean): VoiceCallRecord[] {
      return current()
        .map((record) => visibleVoiceCall(record, canRead))
        .filter((record): record is VoiceCallRecord => record !== null)
        .toReversed()
    },
    search(
      query: string,
      canRead: (destination: VoiceCallDestination) => boolean
    ): VoiceCallRecord[] {
      const needle = query.trim().toLowerCase()
      return this.list(canRead).filter(
        (record) =>
          !needle ||
          record.events.some(
            (event) => 'text' in event && event.text.toLowerCase().includes(needle)
          )
      )
    },
    remove(callId: string): void {
      write(current().filter((record) => record.id !== callId))
    }
  }
}

let browserStore: VoiceCallHistoryStore | null = null

export function browserVoiceCallHistory(): VoiceCallHistoryStore {
  browserStore ??= createVoiceCallHistoryStore(
    browserVoiceStorage,
    () => signedInOrcaAccount() ?? 'local-owner'
  )
  return browserStore
}

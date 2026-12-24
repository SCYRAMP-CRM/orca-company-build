// The browser's record of auxiliary voice-layer sessions, written before each create so a crash or a
// reload still leaves something to clean up. Imported by the main bundle: keep it small.
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { VOICE_MODE_STORAGE_KEYS } from '../../contracts'

export type VoiceLayerRegistryEntry = {
  sessionId: string
  target: RuntimeClientTarget
  worktreeId: string
  attachedChatId: string
  purpose: 'session' | 'speed-test'
  createdAtMs: number
}

let cachedRaw: string | null = null
let cachedEntries: VoiceLayerRegistryEntry[] = []

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readTarget(value: unknown): RuntimeClientTarget | null {
  if (!isRecord(value)) {
    return null
  }
  if (value.kind === 'local') {
    return { kind: 'local' }
  }
  return value.kind === 'environment' && typeof value.environmentId === 'string'
    ? { kind: 'environment', environmentId: value.environmentId }
    : null
}

function readEntry(value: unknown): VoiceLayerRegistryEntry | null {
  if (!isRecord(value)) {
    return null
  }
  const target = readTarget(value.target)
  const { sessionId, worktreeId, attachedChatId, purpose, createdAtMs } = value
  if (
    !target ||
    typeof sessionId !== 'string' ||
    typeof worktreeId !== 'string' ||
    typeof attachedChatId !== 'string' ||
    (purpose !== 'session' && purpose !== 'speed-test') ||
    typeof createdAtMs !== 'number'
  ) {
    return null
  }
  return { sessionId, target, worktreeId, attachedChatId, purpose, createdAtMs }
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readVoiceLayerRegistry(): VoiceLayerRegistryEntry[] {
  let raw: string | null = null
  try {
    raw = storage()?.getItem(VOICE_MODE_STORAGE_KEYS.auxiliarySessions) ?? null
  } catch {
    return []
  }
  if (raw === cachedRaw) {
    return cachedEntries
  }
  let parsed: unknown = null
  try {
    parsed = raw === null ? [] : JSON.parse(raw)
  } catch {
    parsed = []
  }
  cachedRaw = raw
  cachedEntries = (Array.isArray(parsed) ? parsed : [])
    .map(readEntry)
    .filter((entry): entry is VoiceLayerRegistryEntry => entry !== null)
  return cachedEntries
}

function writeVoiceLayerRegistry(entries: VoiceLayerRegistryEntry[]): void {
  try {
    const store = storage()
    if (!store) {
      return
    }
    if (entries.length === 0) {
      store.removeItem(VOICE_MODE_STORAGE_KEYS.auxiliarySessions)
    } else {
      store.setItem(VOICE_MODE_STORAGE_KEYS.auxiliarySessions, JSON.stringify(entries))
    }
  } catch (error) {
    console.warn('[voice-layer] could not save the auxiliary session registry', error)
  }
}

export function addVoiceLayerRegistryEntry(entry: VoiceLayerRegistryEntry): void {
  const rest = readVoiceLayerRegistry().filter((known) => known.sessionId !== entry.sessionId)
  writeVoiceLayerRegistry([...rest, entry])
}

export function removeVoiceLayerRegistryEntry(sessionId: string): void {
  const entries = readVoiceLayerRegistry()
  if (entries.some((entry) => entry.sessionId === sessionId)) {
    writeVoiceLayerRegistry(entries.filter((entry) => entry.sessionId !== sessionId))
  }
}

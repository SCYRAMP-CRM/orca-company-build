import { VOICE_MODE_STORAGE_KEYS } from '../../contracts'
import { subscribeStorageKey } from '../../session/voice-local-storage'
import { VoiceFailure } from '../../voice-failure'

export const OWNER_ENGINE = 'owner-voice'
const KEY = VOICE_MODE_STORAGE_KEYS.ownerProfile
const MODEL = 'ecapa-voxceleb-c59760b0'
const listeners = new Set<() => void>()

export function validEmbedding(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 192 &&
    value.every(Number.isFinite) &&
    Math.abs(Math.hypot(...value) - 1) < 0.0001
  )
}

export function ownerProfileValue(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function decodeOwnerProfile(raw: string | null): number[] | null {
  if (!raw) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (
      value &&
      typeof value === 'object' &&
      'version' in value &&
      value.version === 1 &&
      'model' in value &&
      value.model === MODEL &&
      'embedding' in value &&
      validEmbedding(value.embedding)
    ) {
      return value.embedding
    }
  } catch {
    return null
  }
  return null
}

export function subscribeOwnerProfile(listener: () => void): () => void {
  listeners.add(listener)
  const unsubscribe = subscribeStorageKey(KEY, listener)
  return () => {
    listeners.delete(listener)
    unsubscribe()
  }
}

export function saveOwnerProfile(embedding: number[] | null): void {
  if (embedding && !validEmbedding(embedding)) {
    throw new VoiceFailure('owner-enrollment-failed')
  }
  const value = embedding && JSON.stringify({ version: 1, model: MODEL, embedding })
  try {
    if (value === null) {
      localStorage.removeItem(KEY)
    } else {
      localStorage.setItem(KEY, value)
    }
    if (localStorage.getItem(KEY) !== value) {
      throw new VoiceFailure('owner-storage')
    }
  } catch {
    throw new VoiceFailure('owner-storage')
  }
  listeners.forEach((listener) => listener())
}

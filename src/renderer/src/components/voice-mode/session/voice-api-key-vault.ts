// The Anthropic API key, under its own storage key. It is read from storage on every use and kept
// on no object, and it never reaches an error, a log line or a snapshot.
import { VOICE_MODE_STORAGE_KEYS } from '../contracts'
import type { VoiceApiKeyVault } from '../contracts'
import { VoiceFailure } from '../voice-failure'
import { browserVoiceStorage, subscribeStorageKey, type VoiceStorage } from './voice-local-storage'

const KEY = VOICE_MODE_STORAGE_KEYS.apiKey
const KEY_SHAPE = /^sk-ant-[A-Za-z0-9_-]{20,}$/

export function createVoiceApiKeyVault(storage: VoiceStorage): VoiceApiKeyVault {
  const listeners = new Set<() => void>()
  let stopWatching: (() => void) | null = null
  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }
  const stored = (): string | null => {
    const value = storage.read(KEY)
    return value !== null && KEY_SHAPE.test(value) ? value : null
  }
  return {
    has: () => stored() !== null,
    save(candidate) {
      const trimmed = typeof candidate === 'string' ? candidate.trim() : ''
      if (!KEY_SHAPE.test(trimmed)) {
        return false
      }
      storage.write(KEY, trimmed)
      notify()
      return true
    },
    remove() {
      if (storage.read(KEY) === null) {
        return
      }
      storage.remove(KEY)
      notify()
    },
    async withKey<T>(run: (key: string) => Promise<T>): Promise<T> {
      const key = stored()
      if (key === null) {
        throw new VoiceFailure('layer-not-configured')
      }
      try {
        return await run(key)
      } catch (thrown) {
        // Whatever `run` threw may quote the key: only a VoiceFailure without it passes through.
        if (thrown instanceof VoiceFailure) {
          const detail = thrown.voiceError.detail
          if (detail === undefined || !detail.includes(key)) {
            throw thrown
          }
          throw new VoiceFailure(thrown.voiceError.code)
        }
        throw new VoiceFailure('unknown')
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      stopWatching ??= subscribeStorageKey(KEY, notify)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          stopWatching?.()
          stopWatching = null
        }
      }
    }
  }
}

let vault: VoiceApiKeyVault | null = null

export function getVoiceApiKeyVault(): VoiceApiKeyVault {
  vault ??= createVoiceApiKeyVault(browserVoiceStorage)
  return vault
}

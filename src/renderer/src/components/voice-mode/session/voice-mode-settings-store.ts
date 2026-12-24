import { VOICE_MODE_STORAGE_KEYS } from '../contracts'
import type { VoiceModeSettings, VoiceModeSettingsStore } from '../contracts'
import { browserVoiceStorage, subscribeStorageKey, type VoiceStorage } from './voice-local-storage'
import {
  decodeVoiceSettings,
  encodeVoiceSettings,
  normaliseVoiceSettings
} from './voice-settings-codec'

const KEY = VOICE_MODE_STORAGE_KEYS.settings

export function createVoiceModeSettingsStore(storage: VoiceStorage): VoiceModeSettingsStore {
  let current: VoiceModeSettings = decodeVoiceSettings(storage.read(KEY))
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }
  let stopWatching: (() => void) | null = null
  const reload = (): void => {
    const next = decodeVoiceSettings(storage.read(KEY))
    if (encodeVoiceSettings(next) !== encodeVoiceSettings(current)) {
      current = next
      notify()
    }
  }
  return {
    get: () => current,
    set(patch) {
      const next = normaliseVoiceSettings({ ...current, ...patch }, current)
      if (encodeVoiceSettings(next) === encodeVoiceSettings(current)) {
        return
      }
      current = next
      storage.write(KEY, encodeVoiceSettings(next))
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      stopWatching ??= subscribeStorageKey(KEY, reload)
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

let store: VoiceModeSettingsStore | null = null

export function getVoiceModeSettingsStore(): VoiceModeSettingsStore {
  store ??= createVoiceModeSettingsStore(browserVoiceStorage)
  return store
}

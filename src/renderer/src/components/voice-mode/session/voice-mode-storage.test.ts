import { afterEach, describe, expect, it, vi } from 'vitest'
import { VOICE_MODE_STORAGE_KEYS } from '../contracts'
import { VoiceFailure } from '../voice-failure'
import { createVoiceApiKeyVault } from './voice-api-key-vault'
import { createVoiceModeSettingsStore } from './voice-mode-settings-store'
import { createMemoryVoiceStorage } from './voice-local-storage'
import { DEFAULT_VOICE_SETTINGS } from './voice-settings-codec'

const FAKE_KEY = 'sk-ant-api03-FAKEFAKEFAKEFAKEFAKE_test-key-1234'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('API key vault', () => {
  it('accepts only key-shaped text, trimmed, under its own storage key', () => {
    const storage = createMemoryVoiceStorage()
    const vault = createVoiceApiKeyVault(storage)
    expect(vault.save('not a key')).toBe(false)
    expect(vault.has()).toBe(false)
    expect(vault.save(`  ${FAKE_KEY}\n`)).toBe(true)
    expect(vault.has()).toBe(true)
    expect(storage.entries.get(VOICE_MODE_STORAGE_KEYS.apiKey)).toBe(FAKE_KEY)
    expect(storage.entries.get(VOICE_MODE_STORAGE_KEYS.settings)).toBeUndefined()
  })

  it('never lets the key reach a thrown error or a console call', async () => {
    const calls: unknown[][] = []
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        calls.push(args)
      })
    }
    const vault = createVoiceApiKeyVault(createMemoryVoiceStorage())
    await expect(vault.withKey(() => Promise.resolve(1))).rejects.toBeInstanceOf(VoiceFailure)
    vault.save(FAKE_KEY)
    const thrownByBrain = [
      new Error(`401 for key ${FAKE_KEY}`),
      new VoiceFailure('layer-auth', `bad key ${FAKE_KEY}`),
      FAKE_KEY
    ]
    for (const thrown of thrownByBrain) {
      const error = await vault
        .withKey(() => Promise.reject(thrown))
        .catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(VoiceFailure)
      expect(JSON.stringify(error)).not.toContain(FAKE_KEY)
      expect(String(error)).not.toContain(FAKE_KEY)
      expect(error instanceof Error ? (error.stack ?? '') : '').not.toContain(FAKE_KEY)
    }
    expect(await vault.withKey((key) => Promise.resolve(key.length))).toBe(FAKE_KEY.length)
    expect(JSON.stringify(calls)).not.toContain(FAKE_KEY)
  })
})

describe('settings store', () => {
  it('falls back to the defaults field by field and keeps get() stable', () => {
    const storage = createMemoryVoiceStorage()
    storage.write(
      VOICE_MODE_STORAGE_KEYS.settings,
      JSON.stringify({
        version: 1,
        settings: {
          layer: 'bogus',
          acceptedLayers: ['api-anthropic', 7],
          speechRate: 1.5,
          lang: 42
        }
      })
    )
    const store = createVoiceModeSettingsStore(storage)
    const first = store.get()
    expect(first).toEqual({
      ...DEFAULT_VOICE_SETTINGS,
      acceptedLayers: ['api-anthropic'],
      speechRate: 1.5
    })
    expect(store.get()).toBe(first)
    store.set({ headphones: true })
    expect(store.get()).not.toBe(first)
    expect(store.get().headphones).toBe(true)
    expect(createVoiceModeSettingsStore(storage).get().headphones).toBe(true)
  })

  it('reads a damaged value as the defaults', () => {
    const storage = createMemoryVoiceStorage()
    storage.write(VOICE_MODE_STORAGE_KEYS.settings, '{not json')
    expect(createVoiceModeSettingsStore(storage).get()).toEqual(DEFAULT_VOICE_SETTINGS)
  })
})

// The last speed result per layer, in memory and in localStorage, kept across reloads.
import { VOICE_MODE_STORAGE_KEYS } from '../contracts'
import type { VoiceLayerId, VoiceLayerSpeedResult } from '../contracts'
import { browserVoiceStorage, type VoiceStorage } from './voice-local-storage'
import { VOICE_LAYERS, layerMethod } from './voice-layer-checks'

const KEY = VOICE_MODE_STORAGE_KEYS.speedResults

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readResult(layer: VoiceLayerId, raw: unknown): VoiceLayerSpeedResult | null {
  if (raw === null || typeof raw !== 'object') {
    return null
  }
  const value: Record<string, unknown> = { ...raw }
  if (typeof value.ok !== 'boolean' || typeof value.measuredAtMs !== 'number') {
    return null
  }
  const samples = Array.isArray(value.samplesMs)
    ? value.samplesMs.filter((sample): sample is number => typeof sample === 'number')
    : []
  // A failed result's reason is not kept across reloads: only its figures are.
  return {
    layer,
    method: layerMethod(layer),
    ok: value.ok,
    firstWordMs: nullableNumber(value.firstWordMs),
    firstSentenceMs: nullableNumber(value.firstSentenceMs),
    coldFirstWordMs: nullableNumber(value.coldFirstWordMs),
    samplesMs: samples,
    measuredAtMs: value.measuredAtMs
  }
}

export type VoiceSpeedStore = {
  last(layer: VoiceLayerId): VoiceLayerSpeedResult | null
  save(result: VoiceLayerSpeedResult): void
}

export function createVoiceSpeedStore(storage: VoiceStorage): VoiceSpeedStore {
  let loaded: Map<VoiceLayerId, VoiceLayerSpeedResult> | null = null
  const load = (): Map<VoiceLayerId, VoiceLayerSpeedResult> => {
    if (loaded) {
      return loaded
    }
    loaded = new Map()
    try {
      const parsed: unknown = JSON.parse(storage.read(KEY) ?? '{}')
      const record: Record<string, unknown> =
        parsed !== null && typeof parsed === 'object' ? { ...parsed } : {}
      for (const layer of VOICE_LAYERS) {
        const result = readResult(layer, record[layer])
        if (result) {
          loaded.set(layer, result)
        }
      }
    } catch {
      // A damaged value is no result.
    }
    return loaded
  }
  return {
    last: (layer) => load().get(layer) ?? null,
    save(result) {
      const results = load()
      results.set(result.layer, result)
      storage.write(KEY, JSON.stringify(Object.fromEntries(results)))
    }
  }
}

let store: VoiceSpeedStore | null = null

export function voiceSpeedStore(): VoiceSpeedStore {
  store ??= createVoiceSpeedStore(browserVoiceStorage)
  return store
}

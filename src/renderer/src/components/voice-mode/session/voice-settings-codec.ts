// One versioned JSON value; a stored value of an unknown shape falls back to the defaults field by
// field, so one bad field never resets the rest.
import type { VoiceLayerId, VoiceModeSettings } from '../contracts'
import { GOOGLE_UK_MALE } from '../speech/speech-synthesis/synthesis-voices'

export const VOICE_SETTINGS_VERSION = 1

export const DEFAULT_VOICE_SETTINGS: VoiceModeSettings = {
  layer: null,
  acceptedLayers: [],
  acceptedCrossProviderLayers: [],
  cloudSpeechAccepted: false,
  anthropicModel: 'claude-haiku-5-5',
  subscriptionClaudeModel: null,
  subscriptionCodexModel: null,
  sttEngine: 'web-speech',
  nemotronAfterSpeech: false,
  listenDone: false,
  ttsEngine: 'speech-synthesis',
  ttsVoiceId: GOOGLE_UK_MALE,
  lang: null,
  speechRate: 1,
  headphones: false,
  idleEndMinutes: 5
}

const LAYERS: readonly VoiceLayerId[] = [
  'api-anthropic',
  'subscription-claude',
  'subscription-codex'
]

function isLayer(value: unknown): value is VoiceLayerId {
  return LAYERS.some((layer) => layer === value)
}

function layerList(value: unknown, fallback: VoiceLayerId[]): VoiceLayerId[] {
  return Array.isArray(value) ? [...new Set(value.filter(isLayer))] : fallback
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function nullableText(value: unknown, fallback: string | null): string | null {
  if (value === null) {
    return null
  }
  return typeof value === 'string' && value.trim() ? value : fallback
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Every field checked on its own against `base`. */
export function normaliseVoiceSettings(
  raw: unknown,
  base: VoiceModeSettings = DEFAULT_VOICE_SETTINGS
): VoiceModeSettings {
  const value: Record<string, unknown> =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {}
  return {
    layer: value.layer === null ? null : isLayer(value.layer) ? value.layer : base.layer,
    acceptedLayers: layerList(value.acceptedLayers, base.acceptedLayers),
    acceptedCrossProviderLayers: layerList(
      value.acceptedCrossProviderLayers,
      base.acceptedCrossProviderLayers
    ),
    cloudSpeechAccepted: bool(value.cloudSpeechAccepted, base.cloudSpeechAccepted),
    anthropicModel: text(value.anthropicModel, base.anthropicModel),
    subscriptionClaudeModel: nullableText(
      value.subscriptionClaudeModel,
      base.subscriptionClaudeModel
    ),
    subscriptionCodexModel: nullableText(value.subscriptionCodexModel, base.subscriptionCodexModel),
    sttEngine: text(value.sttEngine, base.sttEngine),
    nemotronAfterSpeech: bool(value.nemotronAfterSpeech, base.nemotronAfterSpeech ?? false),
    listenDone: bool(value.listenDone, base.listenDone ?? false),
    ttsEngine: text(value.ttsEngine, base.ttsEngine),
    ttsVoiceId: nullableText(value.ttsVoiceId, base.ttsVoiceId),
    lang: nullableText(value.lang, base.lang),
    speechRate: number(value.speechRate, base.speechRate, 0.5, 2),
    headphones: bool(value.headphones, base.headphones),
    idleEndMinutes: number(value.idleEndMinutes, base.idleEndMinutes, 1, 60)
  }
}

export function decodeVoiceSettings(stored: string | null): VoiceModeSettings {
  if (stored === null) {
    return DEFAULT_VOICE_SETTINGS
  }
  try {
    const parsed: unknown = JSON.parse(stored)
    const settings =
      parsed !== null && typeof parsed === 'object' && 'settings' in parsed
        ? parsed.settings
        : parsed
    return normaliseVoiceSettings(settings)
  } catch {
    return DEFAULT_VOICE_SETTINGS
  }
}

export function encodeVoiceSettings(settings: VoiceModeSettings): string {
  return JSON.stringify({ version: VOICE_SETTINGS_VERSION, settings })
}

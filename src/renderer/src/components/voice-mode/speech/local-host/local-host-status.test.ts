import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LOCAL_STT_MODEL_ID, localEngineId, localModelOfEngine } from './local-host-model'
import { benchmarkFor, LOCAL_MODEL_BENCHMARKS } from './local-model-benchmarks'
import { rememberedLocalModel, rememberLocalModel } from './local-model-memory'
import { localHostSetupAction } from './local-host-setup'
import {
  hostStartError,
  localHostReadiness,
  localRuntimeBlock,
  offeredLocalModels
} from './local-host-status'
import {
  createWebHostDictationTransport,
  parseHostSpeechState,
  type HostSpeechModel
} from './local-host-transport'

const webClient = vi.hoisted(() => ({ value: false }))
vi.mock('@/app-shell/platform/web-client-location', () => ({
  isWebClientLocation: () => webClient.value
}))

const { getSttEngine, listSttEngines } = await import('../speech-engines')

const MODEL = DEFAULT_LOCAL_STT_MODEL_ID

function model(
  provider: string,
  status: string,
  id: string = MODEL,
  sizeBytes: number | null = 886_381_760
): HostSpeechModel {
  return { id, provider, status, sizeBytes, progress: null }
}

describe('local transcription readiness', () => {
  it('is ready only for the chosen local model, downloaded, with voice input on', () => {
    expect(localHostReadiness({ enabled: true, models: [model('local', 'ready')] }, MODEL)).toEqual(
      { ok: true }
    )
    expect(localHostReadiness({ enabled: true, models: [] }, MODEL)).toMatchObject({
      error: { code: 'local-stt-not-installed' }
    })
    expect(
      localHostReadiness({ enabled: true, models: [model('openai', 'ready')] }, MODEL)
    ).toMatchObject({ error: { code: 'local-stt-not-installed' } })
    expect(
      localHostReadiness({ enabled: true, models: [model('local', 'downloading')] }, MODEL)
    ).toMatchObject({ error: { code: 'local-stt-model-missing', detail: 'downloading' } })
    expect(
      localHostReadiness({ enabled: false, models: [model('local', 'ready')] }, MODEL)
    ).toMatchObject({ error: { code: 'local-stt-voice-off' } })
    // Another tier being ready never makes the chosen one ready.
    expect(
      localHostReadiness(
        { enabled: true, models: [model('local', 'ready', 'whisper-tiny')] },
        'whisper-base'
      )
    ).toMatchObject({ error: { code: 'local-stt-not-installed', detail: 'whisper-base' } })
  })

  it('names host refusals in the option’s terms', () => {
    expect(hostStartError(new Error('voice_dictation_disabled')).code).toBe('local-stt-voice-off')
    expect(hostStartError(new Error('voice_model_not_ready:unavailable')).code).toBe(
      'local-stt-not-installed'
    )
    expect(hostStartError(new Error('voice_model_not_ready:needs-update')).code).toBe(
      'local-stt-model-missing'
    )
    expect(hostStartError(new Error('dictation_session_limit')).code).toBe('local-stt-unreachable')
  })

  it('reads the host list defensively, keeping sizes and progress', () => {
    expect(parseHostSpeechState(null)).toEqual({ enabled: false, models: [] })
    expect(
      parseHostSpeechState({
        enabled: true,
        models: [{ id: 'a', provider: 'local', status: 7, sizeBytes: 12, progress: 'x' }]
      })
    ).toEqual({
      enabled: true,
      models: [{ id: 'a', provider: 'local', status: '', sizeBytes: 12, progress: null }]
    })
  })

  it('offers only the Whisper tiers the computer lists as local, in size order', () => {
    const state = {
      enabled: true,
      models: [
        model('local', 'ready', 'whisper-large-v3-turbo'),
        model('local', 'not-downloaded', 'whisper-tiny', 45_981_088),
        model('local', 'ready', 'parakeet-tdt-0.6b-v3-int8'),
        model('openai', 'ready', 'whisper-small')
      ]
    }
    expect(
      offeredLocalModels(state).map((entry) => [entry.id, entry.status, entry.sizeBytes])
    ).toEqual([
      ['whisper-tiny', 'not-downloaded', 45_981_088],
      ['whisper-large-v3-turbo', 'ready', 886_381_760]
    ])
    expect(localRuntimeBlock({ state, error: null })).toBeNull()
    expect(localRuntimeBlock({ state: { enabled: true, models: [] }, error: null })).toEqual({
      code: 'local-stt-not-installed'
    })
    expect(localRuntimeBlock({ state: { ...state, enabled: false }, error: null })).toEqual({
      code: 'local-stt-voice-off'
    })
    expect(
      localRuntimeBlock({ state: null, error: { code: 'local-stt-unreachable', detail: 'x' } })
    ).toMatchObject({ code: 'local-stt-unreachable' })
  })

  it('shows measured results only for the exact file the computer pins', () => {
    expect(benchmarkFor('whisper-base', 84_962_880)).toBe(LOCAL_MODEL_BENCHMARKS['whisper-base'])
    expect(benchmarkFor('whisper-base', 84_962_881)).toBeNull()
    expect(benchmarkFor('whisper-base', null)).toBeNull()
    expect(benchmarkFor('whisper-huge', 1)).toBeNull()
    for (const [id, row] of Object.entries(LOCAL_MODEL_BENCHMARKS)) {
      expect(localModelOfEngine(`local-host:${id}`)).toBe(id)
      expect(row.commands.words + row.read.words).toBe(row.overall.words)
      expect(row.commands.edits + row.read.edits).toBe(row.overall.edits)
    }
  })

  it('calls the host methods the paired web client dictates with, naming the model', async () => {
    const call = vi.fn(async (method: string, _params?: unknown): Promise<unknown> =>
      method === 'speech.dictation.start'
        ? { dictationId: 'd', modelId: 'whisper-small' }
        : method === 'speech.dictation.finish'
          ? { text: 'hello' }
          : {}
    )
    const transport = createWebHostDictationTransport(async () => call)
    await transport.readState()
    expect(await transport.start('d', 'whisper-small')).toEqual({ modelId: 'whisper-small' })
    await transport.chunk({ dictationId: 'd', audioBase64: 'AAAA', sampleRate: 16_000, seq: 0 })
    expect(await transport.finish('d')).toEqual({ text: 'hello' })
    await transport.cancel('d')
    expect(call.mock.calls.map(([method]) => method)).toEqual([
      'speech.models.list',
      'speech.dictation.start',
      'speech.dictation.chunk',
      'speech.dictation.finish',
      'speech.dictation.cancel'
    ])
    expect(call.mock.calls[1][1]).toEqual({ dictationId: 'd', modelId: 'whisper-small' })
  })
})

describe('local transcription set-up', () => {
  it('offers only the fixes the computer allows from a browser', () => {
    expect(localHostSetupAction({ code: 'local-stt-voice-off' })).toBe('enable-voice')
    expect(
      localHostSetupAction({ code: 'local-stt-model-missing', detail: 'not-downloaded' })
    ).toBe('download-model')
    expect(localHostSetupAction({ code: 'local-stt-model-missing', detail: 'downloading' })).toBe(
      null
    )
    expect(localHostSetupAction({ code: 'local-stt-not-installed' })).toBe(null)
    expect(localHostSetupAction({ code: 'local-stt-unreachable' })).toBe(null)
  })

  it('turns voice on and downloads exactly the chosen model through the host’s own calls', async () => {
    const call = vi.fn(async (_method: string, _params?: unknown): Promise<unknown> => ({}))
    const transport = createWebHostDictationTransport(async () => call)
    await transport.enableVoice()
    await transport.downloadModel('whisper-medium')
    expect(call.mock.calls.map(([method, params]) => [method, params])).toEqual([
      ['speech.dictation.setup', { enabled: true }],
      ['speech.models.download', { modelId: 'whisper-medium' }]
    ])
  })
})

describe('engine registry', () => {
  const saved = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
    clear: () => saved.clear()
  })

  afterEach(() => {
    webClient.value = false
    saved.clear()
  })

  it('offers one local entry after the browser recogniser, only in the paired web client', () => {
    expect(listSttEngines().map((engine) => engine.id)).toEqual(['web-speech', 'owner-voice'])
    expect(getSttEngine(localEngineId(MODEL))).toBeNull()
    webClient.value = true
    expect(listSttEngines().map((engine) => engine.id)).toEqual([
      'web-speech',
      localEngineId(MODEL),
      'owner-voice'
    ])
    rememberLocalModel('whisper-small')
    expect(rememberedLocalModel()).toBe('whisper-small')
    expect(listSttEngines()[1]?.id).toBe('local-host:whisper-small')
  })

  it('has one engine per model and none for unknown or bare ids', () => {
    webClient.value = true
    const small = getSttEngine('local-host:whisper-small')
    expect(small?.id).toBe('local-host:whisper-small')
    expect(getSttEngine('local-host:whisper-small')).toBe(small)
    expect(getSttEngine('local-host:whisper-tiny')).not.toBe(small)
    expect(getSttEngine('local-host')).toBeNull()
    expect(getSttEngine('local-host:whisper-huge')).toBeNull()
  })

  it('keeps the three choices distinct: local never stands in for the owner filter or the browser', () => {
    webClient.value = true
    const local = getSttEngine(localEngineId(MODEL))
    const owner = getSttEngine('owner-voice')
    const browser = getSttEngine('web-speech')
    expect(new Set([local, owner, browser]).size).toBe(3)
    expect(local?.verifiedInputOnly).toBeFalsy()
    expect(owner?.verifiedInputOnly).toBe(true)
    expect(browser?.verifiedInputOnly).toBeFalsy()
  })
})

// Loaded only by the neural engine's open(): fetches the pinned Phonon runtime and model, checks
// every file against its SHA-256, and starts the model in its worker. CPU, one thread: the web
// client is not cross-origin isolated (no SharedArrayBuffer), and that measured 4.7-5x faster than
// real time with first audio in about 35 ms on this PC.
import { VoiceFailure } from '../../voice-failure'
import { buildModuleGraph } from './module-graph'
import {
  PHONON_MODEL,
  PHONON_RUNTIME_MODULES,
  PHONON_VOICES,
  PHONON_WASM,
  type PhononVoicePin
} from './phonon-pins'
import { loadPinnedFile } from './pinned-files'

export type PcmStream = AsyncIterable<Float32Array> & { cancel(): void }

export type PhononSynth = {
  readonly sampleRate: number
  stream(text: string, options: { voice?: string }): PcmStream
  addVoice(name: string, source: Uint8Array): Promise<unknown>
  readonly voices: readonly string[]
}

type PhononModule = { PhononTTS: { load(options: Record<string, unknown>): Promise<PhononSynth> } }

// The probe from the runtime's simd.js: one Relaxed SIMD instruction.
const RELAXED_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 61, 1, 59, 0, 253, 12, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 133, 2, 11
])

function hasRelaxedSimd(): boolean {
  try {
    return WebAssembly.validate(RELAXED_SIMD_PROBE)
  } catch {
    return false
  }
}

function isPhononModule(value: unknown): value is PhononModule {
  if (typeof value !== 'object' || value === null || !('PhononTTS' in value)) {
    return false
  }
  const constructor: unknown = value.PhononTTS
  return (
    typeof constructor === 'function' &&
    'load' in constructor &&
    typeof constructor.load === 'function'
  )
}

const blobUrl = (parts: BlobPart[], type: string): string =>
  URL.createObjectURL(new Blob(parts, { type }))

let loading: Promise<PhononSynth> | null = null
const addedVoices = new Map<string, Promise<void>>()

async function loadRuntime(): Promise<{
  module: PhononModule
  wasmUrl: string
  workerUrl: string
}> {
  const wasm = hasRelaxedSimd() ? PHONON_WASM.relaxedSimd : PHONON_WASM.simd
  const decoder = new TextDecoder()
  const [wasmBytes, ...sources] = await Promise.all([
    loadPinnedFile(wasm),
    ...[...PHONON_RUNTIME_MODULES].map(async ([path, file]) => {
      return [path, decoder.decode(await loadPinnedFile(file))] as const
    })
  ])
  const wasmUrl = blobUrl([wasmBytes], 'application/wasm')
  const assets = new Map([
    ['wasm/phonon_tts_simd_bg.wasm', wasmUrl],
    ['wasm/phonon_tts_bg.wasm', wasmUrl]
  ])
  const urls = buildModuleGraph(new Map(sources), assets, (code) =>
    blobUrl([code], 'text/javascript')
  )
  const indexUrl = urls.get('index.js')
  const workerUrl = urls.get('worker.js')
  if (!indexUrl || !workerUrl) {
    throw new VoiceFailure('tts-unavailable', 'runtime incomplete')
  }
  const module: unknown = await import(/* @vite-ignore */ indexUrl)
  if (!isPhononModule(module)) {
    throw new VoiceFailure('tts-unavailable', 'runtime has no PhononTTS')
  }
  return { module, wasmUrl, workerUrl }
}

async function load(): Promise<PhononSynth> {
  const defaultVoice = PHONON_VOICES[0]
  if (!defaultVoice) {
    throw new VoiceFailure('tts-unavailable', 'no voice pinned')
  }
  const [{ module, wasmUrl, workerUrl }, weights, tokenizer, config, voice] = await Promise.all([
    loadRuntime(),
    loadPinnedFile(PHONON_MODEL.weights),
    loadPinnedFile(PHONON_MODEL.tokenizer),
    loadPinnedFile(PHONON_MODEL.config),
    loadPinnedFile(defaultVoice.file)
  ])
  const urls = [weights, tokenizer, config, voice].map((bytes) =>
    blobUrl([bytes], 'application/octet-stream')
  )
  try {
    return await module.PhononTTS.load({
      lang: 'en',
      quant: 'q8',
      device: 'cpu',
      threads: 1,
      cache: false,
      workerUrl,
      wasmUrl,
      simdWasmUrl: wasmUrl,
      model: {
        weights: { q8: urls[0] },
        tokenizer: urls[1],
        config: urls[2],
        voices: { [defaultVoice.id]: urls[3] },
        defaultVoice: defaultVoice.id
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'load failed'
    throw new VoiceFailure('tts-unavailable', message.slice(0, 200))
  } finally {
    // The worker has read the model files by now; the runtime URLs stay for its imports.
    urls.forEach((url) => URL.revokeObjectURL(url))
  }
}

/** One model per page, shared by every open speaker. */
export function loadPhonon(): Promise<PhononSynth> {
  loading ??= load().catch((error: unknown) => {
    loading = null
    throw error instanceof VoiceFailure ? error : new VoiceFailure('tts-unavailable')
  })
  return loading
}

/** Makes a pinned voice available on the model; resolves its name for `stream()`. */
export async function ensurePhononVoice(synth: PhononSynth, pin: PhononVoicePin): Promise<string> {
  if (synth.voices.includes(pin.id)) {
    return pin.id
  }
  let adding = addedVoices.get(pin.id)
  if (!adding) {
    adding = loadPinnedFile(pin.file).then(async (bytes) => {
      await synth.addVoice(pin.id, new Uint8Array(bytes))
    })
    addedVoices.set(pin.id, adding)
    adding.catch(() => addedVoices.delete(pin.id))
  }
  await adding
  return pin.id
}

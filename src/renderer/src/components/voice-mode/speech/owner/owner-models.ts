import { loadPinnedFile } from '../neural/pinned-files'
import type { OwnerModels } from './owner-policy'

const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/'
const pins = {
  runtime: {
    url: `${ORT_BASE}ort.wasm.bundle.min.mjs`,
    size: 68628,
    sha256: 'cace3b98bee45c1c40ed04e07b984fb66012acacb702e6aecd9008239bf35e99'
  },
  wasm: {
    url: `${ORT_BASE}ort-wasm-simd-threaded.wasm`,
    size: 11905541,
    sha256: '45eaee27761ad883742a8d4b8fce1538d60ce43b51adf1726fafccc59b8c1a15'
  },
  speaker: {
    url: 'https://huggingface.co/Pawls2theWall/equivl-ecapa-voxceleb-onnx/resolve/4393ad2afd9af3621bcf602ac49e380c9de8306b/model_fp16.onnx',
    size: 42324080,
    sha256: 'c59760b0a30dd905e3757cbb9ddf5dde22f9a099dc3e74de77c263cbb202e67c'
  },
  segmentation: {
    url: 'https://huggingface.co/onnx-community/pyannote-segmentation-3.0/resolve/733a93b6473d019a773298e08cefa686894b1854/onnx/model.onnx',
    size: 5986908,
    sha256: '057ee564753071c0b09b5b611648b50ac188d50846bff5f01e9f7bbf1591ea25'
  },
  recognition: {
    url: 'https://huggingface.co/Xenova/wav2vec2-base-960h/resolve/a19f851b3d42865797e410752b4c570c871e4825/onnx/model_quantized.onnx',
    size: 95286046,
    sha256: 'cd5040c147381580ed73258143dd8e0c28e800a09e74ee42ee2b3e8cb4d760a3'
  }
}

type Tensor = { data: Float32Array }
type Session = {
  run(inputs: Record<string, Tensor>): Promise<Record<string, Tensor>>
}
type Runtime = {
  env: { wasm: { numThreads: number; wasmPaths: { wasm: string } } }
  InferenceSession: {
    create(bytes: ArrayBuffer, options: { executionProviders: string[] }): Promise<Session>
  }
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => Tensor
}

// Wav2Vec2 base 960h vocabulary, starting at token 4. Tokens 0-3 are blank/special.
const TOKENS = " etaonihsrdlumwcfgypbvk'xjqz"

function decodeCtc(scores: Float32Array): string {
  if (!scores.length || scores.length % 32 || !scores.every(Number.isFinite)) {
    throw new Error('Invalid ASR output')
  }
  let last = 0
  let text = ''
  for (let offset = 0; offset < scores.length; offset += 32) {
    let best = 0
    for (let id = 1; id < 32; id++) {
      if (scores[offset + id] > scores[offset + best]) {
        best = id
      }
    }
    if (best >= 4 && best !== last) {
      text += TOKENS[best - 4]
    }
    last = best
  }
  return text.trim().replace(/ +/g, ' ')
}

function normalize(samples: Float32Array): Float32Array {
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length
  const variance = samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length
  const deviation = Math.sqrt(variance + 1e-7)
  return samples.map((value) => (value - mean) / deviation)
}

export async function loadOwnerModels(): Promise<OwnerModels> {
  const [runtime, wasm, speaker, segmentation, recognition] = await Promise.all([
    loadPinnedFile(pins.runtime),
    loadPinnedFile(pins.wasm),
    loadPinnedFile(pins.speaker),
    loadPinnedFile(pins.segmentation),
    loadPinnedFile(pins.recognition)
  ])
  const moduleUrl = URL.createObjectURL(new Blob([runtime], { type: 'text/javascript' }))
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }))
  try {
    const ort: Runtime = await import(/* @vite-ignore */ moduleUrl)
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = { wasm: wasmUrl }
    const session = (model: ArrayBuffer): Promise<Session> =>
      ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
    const voice = await session(speaker)
    const detect = await session(segmentation)
    const asr = await session(recognition)
    const tensor = (pcm: Float32Array, channel = false): Tensor =>
      new ort.Tensor('float32', pcm, channel ? [1, 1, pcm.length] : [1, pcm.length])
    return {
      async segment(pcm) {
        return (await detect.run({ input_values: tensor(pcm, true) })).logits.data
      },
      async embed(pcm) {
        return (await voice.run({ waveform: tensor(pcm) })).embedding.data
      },
      async transcribe(pcm) {
        const scores = await asr.run({ input_values: tensor(normalize(pcm)) })
        return decodeCtc(scores.logits.data)
      }
    }
  } finally {
    URL.revokeObjectURL(moduleUrl)
    URL.revokeObjectURL(wasmUrl)
  }
}

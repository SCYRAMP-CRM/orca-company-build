// Measured results for each local Whisper model, shown beside the model choice. Only verified
// numbers: one common small English sample, the exact pinned file (sha256), transcribe-cpp 0.4.1
// on this computer's CPU with 8 threads, warm (second run of each clip in one loaded process).
// A model without a row here is shown as untested; accuracy is never inferred from size.
// Source: the benchmark worker's results (OrcaWhisper\bench\whisper-tiers\results.json, 2026-12-13).

export const LOCAL_MODEL_BENCHMARK_SAMPLE = {
  commands: 'Voice-Command-Sentences test split (CC-BY-4.0), 8 desktop commands, 34 words',
  read: 'LibriSpeech test-clean (CC-BY-4.0), 2 read utterances, 51 words',
  scoring: 'word edits after lowercasing and removing punctuation; numbers not normalised'
} as const

export type BenchmarkGroup = {
  edits: number
  words: number
  /** Whisper only: warm decode time per clip after it ends. */
  medianMs?: number
  rangeMs?: readonly [number, number]
}

export type LocalModelBenchmark = {
  sha256: string
  sizeBytes: number
  commandsExact: number
  commandClips: number
  commands: BenchmarkGroup
  read: BenchmarkGroup
  overall: BenchmarkGroup
  /** Streaming models: measured live, fed in real time in 80 ms chunks at this stream setting. */
  streaming?: {
    rightContext: number
    /** Commands: first words after the speech started (median). */
    firstPartialMs: number
    /** Commands: final text after the speech ended (median), with the clip's trailing quiet. */
    finalAfterSpeechMs: number
    /** Commands whose first words came before their speech ended. */
    partialBeforeEnd: number
  }
}

export const LOCAL_MODEL_BENCHMARKS: Readonly<Record<string, LocalModelBenchmark>> = {
  // Nemotron rows: OrcaWhisper\bench\nemotron-stream\results.json, at the stream setting the host uses for each model.
  'nemotron-speech-streaming-en-0.6b': {
    sha256: '90d8c89714cd31efc88be62a40c6b2bea57e0cc2063af1ffe2c28f1a228ca110',
    sizeBytes: 729_650_176,
    commandsExact: 7,
    commandClips: 8,
    commands: { edits: 2, words: 34 },
    read: { edits: 0, words: 51 },
    overall: { edits: 2, words: 85 },
    streaming: {
      rightContext: 1,
      firstPartialMs: 692,
      finalAfterSpeechMs: 832,
      partialBeforeEnd: 5
    }
  },
  'nemotron-3.5-asr-streaming-0.6b': {
    sha256: 'b94545b313b3223fda7b2857a52681da813935c2127643d1e9ff0c23d988089c',
    sizeBytes: 751_094_240,
    commandsExact: 7,
    commandClips: 8,
    commands: { edits: 2, words: 34 },
    read: { edits: 0, words: 51 },
    overall: { edits: 2, words: 85 },
    streaming: {
      rightContext: 3,
      firstPartialMs: 792,
      finalAfterSpeechMs: 852,
      partialBeforeEnd: 5
    }
  },
  'whisper-tiny': {
    sha256: '325b9c7997cd1eff81ef709d55766565e71be696130cc3a3d444713798706834',
    sizeBytes: 45_981_088,
    commandsExact: 4,
    commandClips: 8,
    commands: { edits: 5, words: 34, medianMs: 107, rangeMs: [80, 118] },
    read: { edits: 2, words: 51, medianMs: 152.5, rangeMs: [144, 161] },
    overall: { edits: 7, words: 85, medianMs: 108.5, rangeMs: [80, 161] }
  },
  'whisper-base': {
    sha256: '81c069428bc8a24551a8169cf31cf09bcfd9d4cf50389ae281323c9aa9648c81',
    sizeBytes: 84_962_880,
    commandsExact: 6,
    commandClips: 8,
    commands: { edits: 4, words: 34, medianMs: 160.5, rangeMs: [134, 556] },
    read: { edits: 1, words: 51, medianMs: 269, rangeMs: [240, 298] },
    overall: { edits: 5, words: 85, medianMs: 168, rangeMs: [134, 556] }
  },
  'whisper-small': {
    sha256: '9b9c8811bbcc82a7766f0fb0925614bdacb0923b2cc630daeac17108b655b860',
    sizeBytes: 269_751_136,
    commandsExact: 7,
    commandClips: 8,
    commands: { edits: 1, words: 34, medianMs: 522.5, rangeMs: [451, 647] },
    read: { edits: 0, words: 51, medianMs: 748, rangeMs: [709, 787] },
    overall: { edits: 1, words: 85, medianMs: 554, rangeMs: [451, 787] }
  },
  'whisper-medium': {
    sha256: '09e6a65e7de377aa5b10bae24608bc6f8ca2ed04b3993ef10d4a02bcd9a82adf',
    sizeBytes: 831_538_144,
    commandsExact: 7,
    commandClips: 8,
    commands: { edits: 1, words: 34, medianMs: 1615, rangeMs: [1471, 2009] },
    read: { edits: 0, words: 51, medianMs: 2801.5, rangeMs: [2503, 3100] },
    overall: { edits: 1, words: 85, medianMs: 1763, rangeMs: [1471, 3100] }
  },
  'whisper-large-v3-turbo': {
    sha256: 'b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183',
    sizeBytes: 886_381_760,
    commandsExact: 8,
    commandClips: 8,
    commands: { edits: 0, words: 34, medianMs: 3071, rangeMs: [2534, 6086] },
    read: { edits: 0, words: 51, medianMs: 3398.5, rangeMs: [3274, 3523] },
    overall: { edits: 0, words: 85, medianMs: 3204, rangeMs: [2534, 6086] }
  }
}

/** Results for the model the computer will actually load: the size it pins must match the measured file. */
export function benchmarkFor(
  modelId: string,
  hostSizeBytes: number | null
): LocalModelBenchmark | null {
  const row = LOCAL_MODEL_BENCHMARKS[modelId]
  return row && hostSizeBytes === row.sizeBytes ? row : null
}

import type * as TranscribeCpp from 'transcribe-cpp'

// Nemotron's attention look-ahead for live streaming, per pinned file: the lowest each checkpoint
// was trained for. transcribe-cpp's default (13) waited ~1.3 s for first words on short commands
// in the 2026-12 Windows CPU bench; these gave ~0.7-0.8 s with the same accuracy or better.
const STREAM_RIGHT_CONTEXT: Readonly<Record<string, number>> = {
  'nemotron-speech-streaming-en-0.6b-Q8_0.gguf': 1,
  'nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf': 3
}

/** Live-stream options for this model file: its right context where one is pinned, else unchanged. */
export function withStreamRightContext(
  gguf: string,
  options: TranscribeCpp.TranscribeOptions
): TranscribeCpp.TranscribeOptions {
  const attContextRight = STREAM_RIGHT_CONTEXT[gguf]
  return attContextRight === undefined
    ? options
    : { ...options, family: { kind: 'parakeet', attContextRight } }
}

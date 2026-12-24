import { describe, expect, it } from 'vitest'
import { withStreamRightContext } from './stt-stream-right-context'

describe('live stream right context', () => {
  const base = { timestamps: 'none', language: 'en' } as const

  it('uses each pinned Nemotron checkpoint’s lowest trained look-ahead', () => {
    expect(withStreamRightContext('nemotron-speech-streaming-en-0.6b-Q8_0.gguf', base)).toEqual({
      ...base,
      family: { kind: 'parakeet', attContextRight: 1 }
    })
    expect(withStreamRightContext('nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf', base)).toEqual({
      ...base,
      family: { kind: 'parakeet', attContextRight: 3 }
    })
  })

  it('leaves every other model unchanged', () => {
    expect(withStreamRightContext('whisper-large-v3-turbo-Q8_0.gguf', base)).toBe(base)
    expect(withStreamRightContext('parakeet-tdt-0.6b-v3-Q8_0.gguf', base)).toBe(base)
  })
})

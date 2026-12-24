import { describe, expect, it } from 'vitest'
import { enrollVoice, verifiedTranscript, type OwnerModels } from './owner-policy'

function voice(index: number): Float32Array {
  const vector = new Float32Array(192)
  vector[index] = 1
  return vector
}

const pcm = new Float32Array(128000).fill(0.08)
const owner = Array.from(voice(0))

function segment(frames = 471): Float32Array {
  const logs = new Float32Array(frames * 7).fill(-30)
  for (let i = 1; i < logs.length; i += 7) {
    logs[i] = 0
  }
  return logs
}

function models(overrides: Partial<OwnerModels> = {}): OwnerModels {
  return {
    segment: async (input) => segment(input.length === 160000 ? 589 : 471),
    embed: async () => voice(0),
    transcribe: async () => {
      throw new Error('Rejected audio reached transcription')
    },
    ...overrides
  }
}

describe('owner verification before transcription', () => {
  it('accepts one consistent speaker and checks every part of a clip', async () => {
    const engine = models({ transcribe: async () => 'verified speech' })
    expect(await enrollVoice(engine, pcm)).toEqual(owner)
    expect(await verifiedTranscript(engine, pcm, owner)).toBe('verified speech')
    const changed = models({ embed: async (part) => voice(part.byteOffset > 0 ? 1 : 0) })
    expect(await enrollVoice(changed, pcm)).toBeNull()
    expect(await verifiedTranscript(changed, pcm, owner)).toBeNull()
  })

  it('never transcribes silence, a different speaker, or a malformed profile', async () => {
    expect(await verifiedTranscript(models(), new Float32Array(128000), owner)).toBeNull()
    expect(await verifiedTranscript(models(), pcm, Array.from(voice(1)))).toBeNull()
    expect(await verifiedTranscript(models(), pcm, owner.slice(1))).toBeNull()
  })

  it('requires agreement on the padded pass even when the original clip looks clean', async () => {
    const engine = models({
      segment: async (input) => {
        if (input.length === 128000) {
          return segment()
        }
        const logs = segment(589)
        logs.set([-30, -30, -30, -30, 0, -30, -30], 700)
        return logs
      }
    })
    expect(await verifiedTranscript(engine, pcm, owner)).toBeNull()
  })

  it('rejects even brief overlap, speaker changes or uncertain segmentation despite a matching embedding', async () => {
    for (const frame of [
      [-30, -30, 0, -30, -30, -30, -30],
      [-30, Math.log(0.8), -30, -30, Math.log(0.2), -30, -30],
      [-30, Number.NaN, -30, -30, -30, -30, -30]
    ]) {
      const logs = segment()
      logs.set(frame, 210)
      const engine = models({ segment: async () => logs })
      expect(await enrollVoice(engine, pcm)).toBeNull()
      expect(await verifiedTranscript(engine, pcm, owner)).toBeNull()
    }
  })
})

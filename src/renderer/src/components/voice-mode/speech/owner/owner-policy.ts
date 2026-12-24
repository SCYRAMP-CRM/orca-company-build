import { validEmbedding } from './owner-profile'

export const SAMPLE_RATE = 16000
export const ENROLL_SAMPLES = 8 * SAMPLE_RATE
export const MAX_SAMPLES = 9 * SAMPLE_RATE

export type OwnerModels = {
  segment(pcm: Float32Array): Promise<Float32Array>
  embed(pcm: Float32Array): Promise<Float32Array>
  transcribe(pcm: Float32Array): Promise<string>
}

function usable(pcm: Float32Array): boolean {
  if (pcm.length < SAMPLE_RATE * 1.6 || pcm.length > MAX_SAMPLES) {
    return false
  }
  let power = 0
  let clipped = 0
  for (const sample of pcm) {
    power += sample * sample
    if (Math.abs(sample) >= 0.99) {
      clipped++
    }
  }
  return Number.isFinite(power) && power / pcm.length > 0.005 ** 2 && clipped < pcm.length * 0.005
}

// Pyannote powerset log probabilities: silence, three solo slots, three overlapping pairs.
// Require a single consistent slot throughout, including the edges of the utterance.
function singleSpeaker(logs: Float32Array, samples: number): boolean {
  const frames = logs.length / 7
  if (!Number.isInteger(frames) || Math.abs(frames - samples / 270) > 6) {
    return false
  }
  let solo = 0
  let confident = 0
  for (let offset = 0; offset < logs.length; offset += 7) {
    const [quiet, a, b, c, ab, ac, bc] = logs.subarray(offset, offset + 7).map(Math.exp)
    const overlap = ab + ac + bc
    const total = quiet + a + b + c + overlap
    if (!Number.isFinite(total) || Math.abs(total - 1) > 0.001 || overlap > 0.1) {
      return false
    }
    const best = Math.max(a, b, c)
    const slot = best === a ? 1 : best === b ? 2 : 3
    if (a + b + c - best > 0.2) {
      return false
    }
    if (best > 0.25) {
      if (solo && solo !== slot) {
        return false
      }
      solo = slot
    }
    if (best > 0.8) {
      confident++
    }
  }
  return confident >= Math.max(75, frames * 0.55)
}

// Check again at the model's training duration. A quiet competing speaker can be
// missed when the segmentation model sees only the short utterance.
async function clearSpeech(models: OwnerModels, pcm: Float32Array): Promise<boolean> {
  if (!usable(pcm) || !singleSpeaker(await models.segment(pcm), pcm.length)) {
    return false
  }
  const padded = new Float32Array(10 * SAMPLE_RATE)
  padded.set(pcm)
  const logs = await models.segment(padded)
  if (logs.length !== 589 * 7) {
    throw new Error('Unexpected segmentation output')
  }
  return singleSpeaker(logs.subarray(0, Math.ceil(pcm.length / 270) * 7), pcm.length)
}

function unit(vector: Float32Array): number[] {
  if (vector.length !== 192) {
    throw new Error('Unexpected speaker output')
  }
  const norm = Math.hypot(...vector)
  const result = Array.from(vector, (value) => value / norm)
  if (!validEmbedding(result)) {
    throw new Error('Invalid speaker output')
  }
  return result
}

function cosine(a: number[], b: number[]): number {
  return a.reduce((sum, value, index) => sum + value * b[index], 0)
}

export async function enrollVoice(
  models: OwnerModels,
  pcm: Float32Array
): Promise<number[] | null> {
  if (pcm.length !== ENROLL_SAMPLES || !(await clearSpeech(models, pcm))) {
    return null
  }
  const first = unit(await models.embed(pcm.subarray(0, ENROLL_SAMPLES / 2)))
  const second = unit(await models.embed(pcm.subarray(ENROLL_SAMPLES / 2)))
  if (cosine(first, second) < 0.5) {
    return null
  }
  return unit(await models.embed(pcm))
}

export async function verifiedTranscript(
  models: OwnerModels,
  pcm: Float32Array,
  profile: number[]
): Promise<string | null> {
  if (!validEmbedding(profile) || !(await clearSpeech(models, pcm))) {
    return null
  }
  const full = unit(await models.embed(pcm))
  if (cosine(full, profile) < 0.55) {
    return null
  }

  // A long owner segment can dominate the whole-clip match. Check shorter spans too.
  const window = 2.5 * SAMPLE_RATE
  const steps = Math.ceil((pcm.length - window) / (2 * SAMPLE_RATE))
  if (steps > 0) {
    for (let i = 0; i <= steps; i++) {
      const start = Math.round(((pcm.length - window) * i) / steps)
      const part = unit(await models.embed(pcm.subarray(start, start + window)))
      if (cosine(part, profile) < 0.42) {
        return null
      }
    }
  }
  return (await models.transcribe(pcm)).trim() || null
}

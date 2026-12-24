// Shared brief 3.11: one cold and three warm turns on the fixed input, measured on the raw reply
// text. Holds the session's Web Lock throughout: the orphan cleanup and a Subscription brain's
// `open()` both assume their caller holds it.
import { VOICE_MODE_WEB_LOCK } from '../contracts'
import type {
  VoiceActionResult,
  VoiceBrain,
  VoiceChatContext,
  VoiceChatRef,
  VoiceError,
  VoiceLayerId,
  VoiceLayerSpeedResult,
  VoiceModeSettingsStore,
  VoicePhase
} from '../contracts'
import { VoiceFailure, toVoiceError } from '../voice-failure'
import type { VoiceBrainPort, VoiceClock } from './voice-core-deps'
import { layerMethod } from './voice-layer-checks'
import { firstSentenceEndAtMs, firstWordAtMs, type TimedDelta } from './first-sentence-end'
import {
  VOICE_SPEED_DIGEST,
  VOICE_SPEED_QUESTIONS,
  VOICE_SPEED_WARM_TURNS
} from './voice-layer-speed-fixture'

const STEP_DEADLINE_MS = 45_000

export type VoiceSpeedDeps = {
  clock: VoiceClock
  settings: VoiceModeSettingsStore
  phase(): VoicePhase
  takeWebLock(name: string): Promise<(() => void) | null>
  brains: VoiceBrainPort
  wallClockMs(): number
}

/** `result.measured`: false when it was refused before measuring (nothing to keep). */
export type VoiceSpeedOutcome = { result: VoiceLayerSpeedResult; measured: boolean }

export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const FIXTURE_CONTEXT: VoiceChatContext = {
  revision: 1,
  digest: VOICE_SPEED_DIGEST,
  changes: null,
  agentName: 'Claude',
  agentWork: 'idle',
  pending: null,
  speakLang: 'en'
}

const REFUSE_ALL = (): Promise<VoiceActionResult> =>
  Promise.resolve({
    ok: false,
    refusal: 'not-user-turn',
    reason: 'This is a speed test. Nothing may act.'
  })

function withDeadline<T>(clock: VoiceClock, promise: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = clock.after(STEP_DEADLINE_MS, () =>
      reject(new VoiceFailure('layer-failed', 'speed test step deadline'))
    )
    promise.then(
      (value) => {
        cancel()
        resolve(value)
      },
      (error: unknown) => {
        cancel()
        reject(error)
      }
    )
  })
}

async function timedTurn(
  clock: VoiceClock,
  brain: VoiceBrain,
  question: string
): Promise<{ calledAt: number; deltas: TimedDelta[] }> {
  const abort = new AbortController()
  const cancel = clock.after(STEP_DEADLINE_MS, () => abort.abort())
  const context = (): Promise<VoiceChatContext> => Promise.resolve(FIXTURE_CONTEXT)
  const deltas: TimedDelta[] = []
  const calledAt = clock.now()
  try {
    for await (const event of brain.turn(
      { kind: 'user', text: question },
      { context, act: REFUSE_ALL, signal: abort.signal }
    )) {
      if (event.type === 'text') {
        deltas.push({ atMs: clock.now(), text: event.delta })
      }
    }
  } finally {
    cancel()
  }
  return { calledAt, deltas }
}

export async function measureLayerSpeed(
  deps: VoiceSpeedDeps,
  layer: VoiceLayerId,
  chat: VoiceChatRef
): Promise<VoiceSpeedOutcome> {
  const base: VoiceLayerSpeedResult = {
    layer,
    method: layerMethod(layer),
    ok: false,
    firstWordMs: null,
    firstSentenceMs: null,
    coldFirstWordMs: null,
    samplesMs: [],
    measuredAtMs: deps.wallClockMs()
  }
  const refused = (error: VoiceError): VoiceSpeedOutcome => ({
    result: { ...base, error },
    measured: false
  })
  if (deps.phase() !== 'off') {
    return refused({ code: 'active-elsewhere', detail: 'a voice session is live' })
  }
  if (!deps.settings.get().acceptedLayers.includes(layer)) {
    return refused({ code: 'layer-notice-required' })
  }
  const release = await deps.takeWebLock(VOICE_MODE_WEB_LOCK)
  if (!release) {
    return refused({ code: 'active-elsewhere' })
  }
  let brain: VoiceBrain | null = null
  try {
    await deps.brains.cleanUpOrphans(chat)
    brain = await deps.brains.create(layer, { purpose: 'speed-test' })
    const opening = brain
    const beforeOpen = deps.clock.now()
    await withDeadline(
      deps.clock,
      opening.open(chat, { context: () => Promise.resolve(FIXTURE_CONTEXT) })
    )
    const questions = VOICE_SPEED_QUESTIONS.slice(0, 1 + VOICE_SPEED_WARM_TURNS)
    let coldFirstWordMs: number | null = null
    const words: number[] = []
    const sentences: number[] = []
    for (const [index, question] of questions.entries()) {
      const { calledAt, deltas } = await timedTurn(deps.clock, opening, question)
      const firstWord = firstWordAtMs(deltas)
      const sentenceEnd = firstSentenceEndAtMs(deltas)
      if (firstWord === null || sentenceEnd === null) {
        throw new VoiceFailure('layer-failed', 'no reply text')
      }
      if (index === 0) {
        coldFirstWordMs = Math.round(firstWord - beforeOpen)
      } else {
        words.push(Math.round(firstWord - calledAt))
        sentences.push(Math.round(sentenceEnd - calledAt))
      }
    }
    return {
      measured: true,
      result: {
        ...base,
        ok: true,
        firstWordMs: median(words),
        firstSentenceMs: median(sentences),
        coldFirstWordMs,
        samplesMs: words
      }
    }
  } catch (thrown) {
    return { measured: true, result: { ...base, error: toVoiceError(thrown) } }
  } finally {
    await brain?.close().catch(() => {})
    release()
  }
}

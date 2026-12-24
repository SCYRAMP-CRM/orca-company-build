import { describe, expect, it } from 'vitest'
import type {
  VoiceBrain,
  VoiceBrainEvent,
  VoiceBrainInput,
  VoiceBrainOptions,
  VoiceChatContext,
  VoicePhase
} from '../contracts'
import { VoiceFailure } from '../voice-failure'
import { measureLayerSpeed, median, type VoiceSpeedDeps } from './voice-layer-speed-measure'
import { createVoiceModeSettingsStore } from './voice-mode-settings-store'
import { createMemoryVoiceStorage } from './voice-local-storage'
import { createFakeClock, type FakeClock } from './test-stand-ins/fake-clock'
import { FAKE_CHAT } from './test-stand-ins/fake-core-deps'
import { VOICE_SPEED_DIGEST, VOICE_SPEED_QUESTIONS } from './voice-layer-speed-fixture'

type Step = [delayMs: number, text: string]

function scriptedBrain(clock: FakeClock, openMs: number, turns: Step[][], failOpen = false) {
  const seen: {
    inputs: VoiceBrainInput[]
    contexts: VoiceChatContext[]
    closed: number
    options: VoiceBrainOptions[]
  } = {
    inputs: [],
    contexts: [],
    closed: 0,
    options: []
  }
  const brain: VoiceBrain = {
    id: 'api-anthropic',
    method: 'api',
    availability: () => Promise.resolve({ ok: true }),
    async open(_chat, deps) {
      seen.contexts.push(await deps.context())
      clock.advance(openMs)
      if (failOpen) {
        throw new VoiceFailure('layer-auth')
      }
    },
    async *turn(input, deps): AsyncGenerator<VoiceBrainEvent> {
      seen.inputs.push(input)
      const refused = await deps.act({ type: 'send_to_agent', text: 'x', delivery: 'queue' })
      expect(refused.ok).toBe(false)
      for (const [delayMs, text] of turns[seen.inputs.length - 1] ?? []) {
        clock.advance(delayMs)
        yield { type: 'text', delta: text }
      }
      yield { type: 'done', firstTextMs: null }
    },
    noteSpoken: () => {},
    close: () => {
      seen.closed += 1
      return Promise.resolve()
    }
  }
  return { brain, seen }
}

function deps(clock: FakeClock, brain: VoiceBrain, overrides: Partial<VoiceSpeedDeps> = {}) {
  const settings = createVoiceModeSettingsStore(createMemoryVoiceStorage())
  settings.set({ acceptedLayers: ['api-anthropic'] })
  const calls: { cleanups: number; created: VoiceBrainOptions[]; locks: number; released: number } =
    {
      cleanups: 0,
      created: [],
      locks: 0,
      released: 0
    }
  const speedDeps: VoiceSpeedDeps = {
    clock,
    settings,
    phase: (): VoicePhase => 'off',
    takeWebLock: () => {
      calls.locks += 1
      return Promise.resolve(() => {
        calls.released += 1
      })
    },
    brains: {
      create: (_layer, options) => {
        calls.created.push(options)
        return Promise.resolve(brain)
      },
      cleanUpOrphans: () => {
        calls.cleanups += 1
        return Promise.resolve()
      }
    },
    wallClockMs: () => 1_700_000_000_000,
    ...overrides
  }
  return { speedDeps, calls }
}

describe('speed comparison (shared brief 3.11)', () => {
  it('measures one cold and three warm turns on the fixed input', async () => {
    const clock = createFakeClock(0)
    const sentence: Step[] = [
      [0, 'Yes, the'],
      [100, ' tests all passed.'],
      [50, ' Nothing else.']
    ]
    const { brain, seen } = scriptedBrain(clock, 2_000, [
      [[500, 'Cold answer here.']],
      [[300, ''], ...sentence],
      [[400, ' '], ...sentence],
      [[350, ''], ...sentence]
    ])
    const { speedDeps, calls } = deps(clock, brain)
    const { result, measured } = await measureLayerSpeed(speedDeps, 'api-anthropic', FAKE_CHAT)
    expect(measured).toBe(true)
    expect(result).toEqual({
      layer: 'api-anthropic',
      method: 'api',
      ok: true,
      coldFirstWordMs: 2_500,
      firstWordMs: 350,
      firstSentenceMs: 500,
      samplesMs: [300, 400, 350],
      measuredAtMs: 1_700_000_000_000
    })
    expect(seen.inputs.map((input) => (input.kind === 'user' ? input.text : ''))).toEqual(
      VOICE_SPEED_QUESTIONS.slice(0, 4)
    )
    expect(seen.contexts[0]?.digest).toBe(VOICE_SPEED_DIGEST)
    expect(calls).toEqual({
      cleanups: 1,
      created: [{ purpose: 'speed-test' }],
      locks: 1,
      released: 1
    })
    expect(seen.closed).toBe(1)
  })

  it('always closes the brain and releases the lock after a failure', async () => {
    const clock = createFakeClock(0)
    const { brain, seen } = scriptedBrain(clock, 100, [], true)
    const { speedDeps, calls } = deps(clock, brain)
    const { result, measured } = await measureLayerSpeed(speedDeps, 'api-anthropic', FAKE_CHAT)
    expect(measured).toBe(true)
    expect(result).toMatchObject({ ok: false, error: { code: 'layer-auth' }, firstWordMs: null })
    expect(seen.closed).toBe(1)
    expect(calls.released).toBe(1)
  })

  it('refuses while a session is live, for a layer not accepted, and when the lock is taken', async () => {
    const clock = createFakeClock(0)
    const { brain } = scriptedBrain(clock, 0, [])
    const live = deps(clock, brain, { phase: () => 'listening' })
    expect(await measureLayerSpeed(live.speedDeps, 'api-anthropic', FAKE_CHAT)).toMatchObject({
      measured: false,
      result: { ok: false, error: { code: 'active-elsewhere' } }
    })
    const notAccepted = deps(clock, brain)
    expect(
      await measureLayerSpeed(notAccepted.speedDeps, 'subscription-codex', FAKE_CHAT)
    ).toMatchObject({
      measured: false,
      result: { ok: false, error: { code: 'layer-notice-required' } }
    })
    const locked = deps(clock, brain, { takeWebLock: () => Promise.resolve(null) })
    expect(await measureLayerSpeed(locked.speedDeps, 'api-anthropic', FAKE_CHAT)).toMatchObject({
      measured: false,
      result: { error: { code: 'active-elsewhere' } }
    })
    expect(locked.calls.created).toEqual([])
  })

  it('takes the median', () => {
    expect(median([300, 100, 200])).toBe(200)
    expect(median([100, 200])).toBe(150)
    expect(median([])).toBeNull()
  })
})

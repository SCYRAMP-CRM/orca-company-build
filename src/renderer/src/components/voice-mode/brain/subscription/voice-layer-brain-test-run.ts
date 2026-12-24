// Opens a Subscription brain on the fake host and runs turns on it, for the brain's tests.
import { vi } from 'vitest'
import type {
  VoiceActionResult,
  VoiceBrain,
  VoiceBrainEvent,
  VoiceBrainInput,
  VoiceChatContext,
  VoiceChatRef
} from '../../contracts'
import { createVoiceLayerBrain } from './voice-layer-brain'
import { createFakeVoiceLayerEnv, fakeSettings, type FakeReply } from './voice-layer-test-host'

export const FAKE_CHAT: VoiceChatRef = {
  sessionId: 'chat-1',
  target: { kind: 'local' },
  agent: 'claude',
  worktreeId: 'wt',
  tabId: 'tab-1'
}

type FakeEnv = ReturnType<typeof createFakeVoiceLayerEnv>

let revision = 1

function context(digest = 'the agent refactored billing'): () => Promise<VoiceChatContext> {
  return async () => {
    revision += 1
    return {
      revision,
      digest,
      changes: null,
      agentName: 'Claude',
      agentWork: 'idle',
      pending: null,
      speakLang: 'en'
    }
  }
}

/** A brain opened on a fake host; `script` answers every message after the primer. */
export async function openFakeBrain(
  script: (env: FakeEnv, text: string, index: number) => FakeReply
): Promise<{ env: FakeEnv; brain: VoiceBrain }> {
  const env: FakeEnv = createFakeVoiceLayerEnv((text, index) =>
    index === 0 ? { chunks: ['The agent refactored billing.'] } : script(env, text, index)
  )
  const brain = createVoiceLayerBrain({
    agent: 'claude',
    settings: fakeSettings(),
    options: { purpose: 'session' },
    ports: env.ports
  }).brain
  await brain.open(FAKE_CHAT, { context: context() })
  return { env, brain }
}

export const user = (text: string): VoiceBrainInput => ({ kind: 'user', text })

export async function runTurn(
  brain: VoiceBrain,
  input: VoiceBrainInput,
  options: { digest?: string; signal?: AbortSignal; onText?: (text: string) => void } = {}
) {
  const act = vi.fn(async (): Promise<VoiceActionResult> => ({ ok: true, text: 'done' }))
  const events: VoiceBrainEvent[] = []
  let error: unknown = null
  try {
    for await (const event of brain.turn(input, {
      context: context(options.digest),
      act,
      signal: options.signal ?? new AbortController().signal
    })) {
      events.push(event)
      if (event.type === 'text') {
        options.onText?.(event.delta)
      }
    }
  } catch (thrown) {
    error = thrown
  }
  const text = events.map((event) => (event.type === 'text' ? event.delta : '')).join('')
  return { act, events, error, text }
}

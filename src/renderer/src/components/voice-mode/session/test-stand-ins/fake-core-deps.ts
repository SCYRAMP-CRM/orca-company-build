// The whole seam as stand-ins, plus a started session, for the turn-loop tests and the scripted run.
import type {
  VoiceChatRef,
  VoiceLayerId,
  VoiceModeController,
  VoiceModeSettings
} from '../../contracts'
import type { VoiceCoreDeps, VoiceDictationState } from '../voice-core-deps'
import { createVoiceModeController } from '../voice-controller-core'
import { createVoiceModeSettingsStore } from '../voice-mode-settings-store'
import { createVoiceApiKeyVault } from '../voice-api-key-vault'
import { createMemoryVoiceStorage } from '../voice-local-storage'
import { createFakeClock, flushMicrotasks, type FakeClock } from './fake-clock'
import {
  createFakeCuePlayer,
  createFakeSttEngine,
  createFakeTtsEngine,
  type FakeCuePlayer,
  type FakeSpeaker,
  type FakeSttEngine,
  type FakeTtsEngine
} from './fake-speech'
import { createFakeMicMonitor, type FakeMicMonitor } from './fake-monitor'
import { createFakeBrain, type FakeBrain } from './fake-brain'
import { createFakeBridge, type FakeBridge } from './fake-bridge'

export const FAKE_CHAT: VoiceChatRef = {
  sessionId: 'session-abc12345',
  target: { kind: 'local' },
  agent: 'claude',
  worktreeId: 'wt-1',
  tabId: 'tab-1'
}

type HarnessState = {
  cues: FakeCuePlayer[]
  brains: FakeBrain[]
  dictation: VoiceDictationState
  controls: string[]
  lockTaken: boolean
  locksHeld: number
  /** Runs on every brain the core creates, before it is used. */
  brainSetup: ((brain: FakeBrain) => void) | null
}

export type FakeHarness = {
  deps: VoiceCoreDeps
  clock: FakeClock
  stt: FakeSttEngine
  tts: FakeTtsEngine
  monitor: FakeMicMonitor | null
  bridge: FakeBridge
  state: HarnessState
  controller: VoiceModeController
  setDictation(state: VoiceDictationState): void
  speaker(): FakeSpeaker
  brain(): FakeBrain
  cueLog(): string[]
}

export function createFakeHarness(
  options: {
    monitor?: boolean
    settings?: Partial<VoiceModeSettings>
    tts?: Parameters<typeof createFakeTtsEngine>[0]
    sttEchoSafe?: boolean
  } = {}
): FakeHarness {
  const clock = createFakeClock()
  const settings = createVoiceModeSettingsStore(createMemoryVoiceStorage())
  settings.set({
    layer: 'api-anthropic',
    acceptedLayers: ['api-anthropic', 'subscription-claude'],
    cloudSpeechAccepted: true,
    ...options.settings
  })
  const stt = createFakeSttEngine({ echoSafe: options.sttEchoSafe })
  const tts = createFakeTtsEngine(options.tts)
  const monitor = options.monitor === false ? null : createFakeMicMonitor(clock)
  const bridge = createFakeBridge()
  const dictationListeners = new Set<() => void>()
  const state: HarnessState = {
    cues: [],
    brains: [],
    dictation: 'idle',
    controls: [],
    lockTaken: false,
    locksHeld: 0,
    brainSetup: null
  }
  const deps: VoiceCoreDeps = {
    clock,
    settings,
    vault: createVoiceApiKeyVault(createMemoryVoiceStorage()),
    speech: {
      getSttEngine: (id) => (id === 'web-speech' || id === 'scripted' ? stt : null),
      getTtsEngine: (id) => (id === 'speech-synthesis' ? tts : null),
      createMicMonitor: () => monitor,
      createCuePlayer: () => {
        const player = createFakeCuePlayer()
        state.cues.push(player)
        return player
      }
    },
    brains: {
      create: (layer: VoiceLayerId) => {
        const brain = createFakeBrain(layer)
        state.brainSetup?.(brain)
        state.brains.push(brain)
        return Promise.resolve(brain)
      },
      cleanUpOrphans: () => Promise.resolve()
    },
    createBridge: () => bridge,
    platform: {
      isSecureContext: () => true,
      hasMediaDevices: () => true,
      language: () => 'en-IN',
      isTouchDevice: () => false,
      takeWebLock: () => {
        if (state.lockTaken) {
          return Promise.resolve(null)
        }
        state.locksHeld += 1
        return Promise.resolve(() => {
          state.locksHeld -= 1
        })
      },
      takeWakeLock: () => Promise.resolve(null),
      onPageExit: () => () => {},
      onVisibilityChange: () => () => {}
    },
    dictation: {
      state: () => state.dictation,
      control: (action) => {
        state.controls.push(action)
      },
      subscribe: (listener) => {
        dictationListeners.add(listener)
        return () => dictationListeners.delete(listener)
      }
    },
    chats: {
      resolve: (chat) => chat,
      title: () => 'Test chat',
      subscribe: () => () => {}
    },
    lastSpeed: () => null
  }
  return {
    deps,
    clock,
    stt,
    tts,
    monitor,
    bridge,
    state,
    controller: createVoiceModeController(deps),
    setDictation(next) {
      state.dictation = next
      dictationListeners.forEach((listener) => listener())
    },
    speaker: () => tts.speaker(),
    brain: () => {
      const last = state.brains.at(-1)
      if (!last) {
        throw new Error('no brain created')
      }
      return last
    },
    cueLog: () => state.cues.flatMap((player) => player.cues)
  }
}

/** Starts a session and brings it to `listening` (permission granted, recogniser up). */
export async function startListening(harness: FakeHarness): Promise<void> {
  const result = harness.controller.start(FAKE_CHAT)
  await flushMicrotasks(80)
  harness.stt.events?.onListening()
  const outcome = await result
  if (!outcome.ok) {
    throw new Error(`start failed: ${outcome.error.code}`)
  }
  await flushMicrotasks()
}

/** The user says something the recogniser turns into one utterance. */
export async function userSays(
  harness: FakeHarness,
  text: string,
  durationMs = 800
): Promise<void> {
  const events = harness.stt.events
  if (!events) {
    throw new Error('recogniser not started')
  }
  const startedAtMs = harness.clock.now()
  events.onSpeechStart()
  harness.clock.advance(durationMs)
  events.onUtterance(text, { startedAtMs, speechEndedAtMs: harness.clock.now() })
  await flushMicrotasks()
}

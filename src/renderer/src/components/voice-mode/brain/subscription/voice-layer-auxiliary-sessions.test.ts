import { afterEach, describe, expect, it, vi } from 'vitest'

const feedState = vi.hoisted(() => ({
  summaries: new Map<string, { conversationName?: string; conversationNameSource?: 'user' }>(),
  names: new Map<string, { conversationName: string | null; conversationNameSource?: 'user' }>()
}))

vi.mock('@/runtime/native-chat/status/structured-agent-session-status-feed', () => ({
  getStructuredAgentSessionStatusFeed: () => ({
    getSnapshot: () => feedState.summaries,
    getNamingSnapshot: () => feedState.names
  })
}))

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key)
})

const {
  VOICE_LAYER_CHAT_NAME,
  holdLiveVoiceLayerSession,
  isVoiceLayerAuxiliarySession,
  releaseLiveVoiceLayerSession
} = await import('./voice-layer-auxiliary-sessions')
const { addVoiceLayerRegistryEntry, removeVoiceLayerRegistryEntry } =
  await import('./voice-layer-registry')

const LOCAL = { kind: 'local' } as const

afterEach(() => {
  storage.clear()
  feedState.summaries.clear()
  feedState.names.clear()
})

describe('isVoiceLayerAuxiliarySession', () => {
  it('knows the sessions a live brain of this page holds', () => {
    holdLiveVoiceLayerSession('live-1')
    expect(isVoiceLayerAuxiliarySession('live-1', null)).toBe(true)
    releaseLiveVoiceLayerSession('live-1')
    expect(isVoiceLayerAuxiliarySession('live-1', null)).toBe(false)
  })

  it('knows the sessions in the registry, including ones a reload left behind', () => {
    addVoiceLayerRegistryEntry({
      sessionId: 'left-1',
      target: LOCAL,
      worktreeId: 'wt',
      attachedChatId: 'chat',
      purpose: 'session',
      createdAtMs: 1
    })
    expect(isVoiceLayerAuxiliarySession('left-1', null)).toBe(true)
    removeVoiceLayerRegistryEntry('left-1')
    expect(isVoiceLayerAuxiliarySession('left-1', null)).toBe(false)
  })

  it('knows another browser’s voice layer by its user-set reserved name, and only by that', () => {
    feedState.summaries.set('other-1', {
      conversationName: VOICE_LAYER_CHAT_NAME,
      conversationNameSource: 'user'
    })
    feedState.names.set('other-2', {
      conversationName: VOICE_LAYER_CHAT_NAME,
      conversationNameSource: 'user'
    })
    feedState.summaries.set('generated-name', { conversationName: VOICE_LAYER_CHAT_NAME })
    expect(isVoiceLayerAuxiliarySession('other-1', LOCAL)).toBe(true)
    expect(isVoiceLayerAuxiliarySession('other-2', LOCAL)).toBe(true)
    expect(isVoiceLayerAuxiliarySession('generated-name', LOCAL)).toBe(false)
    expect(isVoiceLayerAuxiliarySession('other-1', null)).toBe(false)
    expect(isVoiceLayerAuxiliarySession('a-chat', LOCAL)).toBe(false)
  })

  it('ignores a registry value of the wrong shape', () => {
    storage.set('orca.voiceMode.auxiliarySessions.v1', '{"sessionId":"x"}')
    expect(isVoiceLayerAuxiliarySession('x', null)).toBe(false)
    storage.set('orca.voiceMode.auxiliarySessions.v1', 'not json')
    expect(isVoiceLayerAuxiliarySession('x', null)).toBe(false)
  })
})

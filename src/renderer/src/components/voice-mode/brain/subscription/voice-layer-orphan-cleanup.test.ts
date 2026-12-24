import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceChatRef } from '../../contracts'

const hostCalls = vi.hoisted(() => ({ delete: vi.fn(), close: vi.fn() }))

vi.mock('./voice-layer-host-calls', () => ({
  voiceLayerHostCalls: { delete: hostCalls.delete, close: hostCalls.close, history: vi.fn() }
}))
vi.mock('@/runtime/native-chat/status/structured-agent-session-status-feed', () => ({
  getStructuredAgentSessionStatusFeed: () => {
    throw new Error('status feed unreachable')
  }
}))

const CHAT: VoiceChatRef = {
  sessionId: 'chat-1',
  target: { kind: 'local' },
  agent: 'claude',
  worktreeId: 'wt',
  tabId: 'tab-1'
}

describe('cleanUpVoiceLayerOrphans', () => {
  beforeEach(() => {
    hostCalls.delete.mockRejectedValue(new Error('host unreachable'))
    hostCalls.close.mockRejectedValue(new Error('host unreachable'))
  })

  it('resolves, never rejects, when every host call fails', async () => {
    const storage = new Map<string, string>([
      [
        'orca.voiceMode.auxiliarySessions.v1',
        JSON.stringify([
          {
            sessionId: 'orphan',
            target: { kind: 'local' },
            worktreeId: 'wt',
            attachedChatId: 'chat-1',
            purpose: 'session',
            createdAtMs: 1
          }
        ])
      ]
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cleanUpVoiceLayerOrphans } = await import('./voice-layer-orphan-cleanup')
    await expect(cleanUpVoiceLayerOrphans(CHAT)).resolves.toBeUndefined()
    expect(storage.get('orca.voiceMode.auxiliarySessions.v1')).toContain('orphan')
    vi.unstubAllGlobals()
  })
})

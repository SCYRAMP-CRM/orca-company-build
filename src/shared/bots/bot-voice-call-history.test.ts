import { expect, it } from 'vitest'
import {
  lastVisibleVoiceCallDestination,
  recordVoiceCallEvent,
  safeVoiceCallText,
  visibleVoiceCall,
  type VoiceCallRecord
} from './bot-voice-call-history'

const a = {
  sessionId: 'a',
  target: { kind: 'local' as const },
  agent: 'codex',
  worktreeId: 'a',
  tabId: 'a',
  bot: { hostId: 'local' as const, id: 'a' }
}
const b = {
  sessionId: 'b',
  target: { kind: 'local' as const },
  agent: 'codex',
  worktreeId: 'b',
  tabId: 'b',
  bot: { hostId: 'local' as const, id: 'b' }
}
const empty: VoiceCallRecord = {
  version: 1,
  id: 'call',
  ownerScope: 'owner',
  startedAtMs: 1,
  endedAtMs: null,
  destination: a,
  events: []
}

it('keeps one event per accepted utterance and hides revoked destinations', () => {
  const first = recordVoiceCallEvent(empty, {
    kind: 'user',
    id: 'heard-1',
    atMs: 2,
    destination: a,
    text: 'Check it'
  })
  const revised = recordVoiceCallEvent(first, {
    kind: 'user',
    id: 'heard-1',
    atMs: 3,
    destination: a,
    text: 'Check it now'
  })
  const transferred = recordVoiceCallEvent(revised, {
    kind: 'transfer',
    id: 'transfer-1',
    atMs: 4,
    destination: b,
    from: a.bot,
    to: b.bot,
    name: 'B'
  })
  const finished = recordVoiceCallEvent(transferred, {
    kind: 'assistant',
    id: 'reply-1',
    atMs: 5,
    destination: b,
    text: 'I can help.'
  })
  expect(finished.events).toHaveLength(3)
  expect(visibleVoiceCall(finished, (destination) => destination.bot?.id === 'a')?.events).toEqual([
    revised.events[0]
  ])
  expect(
    lastVisibleVoiceCallDestination(
      visibleVoiceCall(finished, (destination) => destination.bot?.id === 'b')!
    )
  ).toEqual(b)
})

it('omits likely credential text from durable memory', () => {
  expect(safeVoiceCallText('The build passed.')).toBe('The build passed.')
  expect(safeVoiceCallText('My access token is abc')).toBeNull()
  expect(safeVoiceCallText('sk-abcdefghijklmnopqrstuvwx')).toBeNull()
  expect(safeVoiceCallText('Join at orca://pair?code=abc')).toBeNull()
})

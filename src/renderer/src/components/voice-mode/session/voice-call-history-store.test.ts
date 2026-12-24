import { expect, it } from 'vitest'
import { createMemoryVoiceStorage } from './voice-local-storage'
import { createVoiceCallHistoryStore } from './voice-call-history-store'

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

it('persists a distinct call, filters revoked bot text and isolates account switches', () => {
  const storage = createMemoryVoiceStorage()
  let owner = 'one'
  const store = createVoiceCallHistoryStore(storage, () => owner)
  store.begin(a, 1, 'call-1')
  store.append('call-1', { kind: 'user', id: 'u', atMs: 2, destination: a, text: 'Hello' })
  store.append('call-1', {
    kind: 'transfer',
    id: 't',
    atMs: 3,
    destination: b,
    from: a.bot,
    to: b.bot,
    name: 'B'
  })
  store.append('call-1', { kind: 'assistant', id: 'r', atMs: 4, destination: b, text: 'Ready' })
  store.end('call-1', 5)
  const reopened = createVoiceCallHistoryStore(storage, () => owner)
  expect(
    reopened
      .get('call-1', (destination) => destination.bot?.id === 'a')
      ?.events.map((event) => event.id)
  ).toEqual(['u'])
  expect(
    reopened
      .get('call-1', (destination) => destination.bot?.id === 'b')
      ?.events.map((event) => event.id)
  ).toEqual(['t', 'r'])
  owner = 'two'
  expect(reopened.list(() => true)).toEqual([])
  owner = 'one'
  reopened.remove('call-1')
  expect(reopened.list(() => true)).toEqual([])
})

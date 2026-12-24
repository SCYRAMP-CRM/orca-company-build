import { describe, expect, it, vi } from 'vitest'
import { buildVoiceDigest, VOICE_DIGEST_MAX_CHARS } from './voice-bridge-digest'
import { summarizeBotActivity, summarizeSessionWorkers } from './voice-fleet-status'
import { createVoiceAgentBridge } from './voice-agent-bridge'
import { createVoiceWorkerContext } from './voice-worker-context'
import { callerHasListedBot } from './voice-fleet-read'
import {
  assistantMessage,
  createFakeBridgePorts,
  journalItem,
  userMessage
} from './test-stand-ins/fake-bridge-ports'
import { createFakeClock, flushMicrotasks } from '../session/test-stand-ins/fake-clock'
import type { OrchestrationSessionWorker } from '../../../../../shared/orchestration-session-workers'
import type { BotActivityRead } from '../../../../../shared/bots/bot-activity-schema'
import type { AgentSessionConversationOutline } from '../../../../../shared/agent-session/view/messages/agent-session-conversation-outline'

function worker(
  title: string,
  overrides: Partial<OrchestrationSessionWorker> = {}
): OrchestrationSessionWorker {
  return {
    dispatchId: title,
    taskId: title,
    runId: 'run',
    title,
    agent: 'codex',
    state: 'working',
    liveness: 'live',
    host: 'local',
    worktreeId: null,
    paneKey: null,
    chatSessionId: null,
    startedAt: 1,
    settledAt: null,
    ...overrides
  }
}

describe('voice context boundaries', () => {
  it('keeps the latest reversal and decision in a long chat without tool traces or secrets', () => {
    const items = [userMessage('u0', 'Build the site, then publish it.')]
    for (let index = 0; index < 80; index++) {
      items.push(assistantMessage(`a${index}`, `Plan ${index}: ${'working '.repeat(90)}`))
    }
    items.push(
      journalItem('tool', {
        kind: 'tool-call',
        name: 'private command',
        input: 'secret',
        state: 'completed'
      })
    )
    items.push(userMessage('u1', 'Correction: do not publish it. Keep the draft for review.'))
    items.push(assistantMessage('a-last', 'The draft is ready; publication has not happened.'))
    const digest = buildVoiceDigest(items, null)
    expect(digest).toContain('Initial request: [user] Build the site, then publish it.')
    expect(digest).toContain('Correction: do not publish it')
    expect(digest).toContain('publication has not happened')
    expect(digest).not.toContain('private command')
    expect(digest).not.toContain('secret')
    expect(digest.length).toBeLessThanOrEqual(VOICE_DIGEST_MAX_CHARS)
  })

  it('reports worker status as reported evidence and keeps a named answer scoped', () => {
    const rows = [
      worker('Search work', {
        activity: 'blocked',
        pendingQuestion: true,
        progressNote: 'Waiting for a decision'
      }),
      worker('Deploy work', { state: 'completed', liveness: 'exited', summary: 'Build passed' }),
      worker('Other task', { state: 'unverifiable', liveness: 'unverifiable' })
    ]
    const all = summarizeSessionWorkers(rows, { kind: 'all' })
    expect(all.map((line) => line.name)).toEqual(['Search work', 'Other task'])
    expect(all[0]?.summary).toContain('waiting for its coordinator')
    expect(all[1]?.summary).toContain('may be stale')
    const named = summarizeSessionWorkers(rows, { kind: 'named', name: 'Deploy' })
    expect(named).toHaveLength(1)
    expect(named[0]?.summary).toContain('does not establish deployment')
    expect(named[0]?.summary).toContain('reported result: Build passed')
  })

  it('shows multiple authorized chat workers without importing another bot', () => {
    const activity: BotActivityRead = {
      workers: [
        {
          kind: 'worker',
          key: 'one',
          dispatchId: 'd1',
          title: 'Chat 4 design',
          dot: 'working',
          origin: { kind: 'chat' },
          paneKey: null,
          workspaceId: null,
          at: 1,
          worker: worker('Chat 4 design')
        },
        {
          kind: 'worker',
          key: 'two',
          dispatchId: 'd2',
          title: 'Chat 5 fleet',
          dot: 'waiting',
          origin: { kind: 'session', label: 'second chat' },
          paneKey: null,
          workspaceId: null,
          at: 2,
          worker: worker('Chat 5 fleet')
        }
      ],
      inProgress: [],
      completed: [],
      automations: [],
      waits: [],
      readAt: 3
    }
    const all = summarizeBotActivity({ name: 'Orca' }, activity, { kind: 'all' })
    expect(all.map((line) => line.name)).toEqual(['Orca: Chat 4 design', 'Orca: Chat 5 fleet'])
    expect(
      summarizeBotActivity({ name: 'Orca' }, activity, { kind: 'named', name: 'Fleet' })
    ).toHaveLength(1)
    expect(
      summarizeBotActivity({ name: 'Orca' }, activity, { kind: 'named', name: 'second chat' })
    ).toHaveLength(1)
    expect(
      summarizeBotActivity({ name: 'Orca' }, activity, { kind: 'named', name: 'Secret bot' })
    ).toEqual([])
    expect(
      summarizeBotActivity({ name: 'Orca' }, activity, { kind: 'all' }, new Set(['d1']))
    ).toHaveLength(1)
  })

  it('rejects an old outline after a reset and an old bridge after transfer', async () => {
    const ports = createFakeBridgePorts({ items: [userMessage('u1', 'Current task')] })
    const pending: ((outline: AgentSessionConversationOutline) => void)[] = []
    ports.sources.readOutline = () => new Promise((resolve) => pending.push(resolve))
    const bridge = createVoiceAgentBridge(
      {
        sessionId: 'target-a',
        target: { kind: 'local' },
        agent: 'codex',
        worktreeId: 'w',
        tabId: 't'
      },
      { ...ports, clock: createFakeClock() }
    )
    bridge.open()
    ports.update({ epoch: 'e2', fence: 4, items: [userMessage('u2', 'New target state')] })
    const outline = (preview: string, epoch: string): AgentSessionConversationOutline => ({
      sessionId: 'target-a',
      cursor: { epoch, sequence: 1 },
      omittedEntries: 0,
      entries: [{ itemId: preview, sequence: 1, preview, imageCount: 0 }]
    })
    pending[1]!(outline('new outline', 'e2'))
    pending[0]!(outline('old outline', 'e1'))
    await flushMicrotasks()
    expect(bridge.context().digest).toContain('new outline')
    expect(bridge.context().digest).not.toContain('old outline')
    bridge.dispose()
    expect(() => bridge.context()).toThrow()
  })

  it('drops a worker read from before a material change or transfer', async () => {
    let revision = 1
    let active = true
    const pending: ((value: { workers: OrchestrationSessionWorker[] }) => void)[] = []
    const context = createVoiceWorkerContext({
      sources: { readWorkers: () => new Promise((resolve) => pending.push(resolve)) },
      revision: () => revision,
      active: () => active
    })
    const first = context.refresh()
    revision = 2
    const second = context.refresh()
    pending[1]!({ workers: [worker('New owner')] })
    await second
    pending[0]!({ workers: [worker('Old owner')] })
    await first
    expect(context.text()).toContain('New owner')
    expect(context.text()).not.toContain('Old owner')
    context.reset()
    active = false
    await expect(context.refresh()).rejects.toThrow()
    expect(context.text()).not.toContain('New owner')
  })

  it('refreshes worker progress after the cache window without a chat revision change', async () => {
    let now = 10_000
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    try {
      const pending: ((value: { workers: OrchestrationSessionWorker[] }) => void)[] = []
      const context = createVoiceWorkerContext({
        sources: { readWorkers: () => new Promise((resolve) => pending.push(resolve)) },
        revision: () => 1,
        active: () => true
      })
      const first = context.refresh()
      pending[0]!({ workers: [worker('Task', { progressNote: 'planning' })] })
      await first
      expect(context.text()).toContain('planning')
      now += 3_001
      const second = context.refresh()
      expect(pending).toHaveLength(2)
      pending[1]!({ workers: [worker('Task', { progressNote: 'verified' })] })
      await second
      expect(context.text()).toContain('verified')
    } finally {
      clock.mockRestore()
    }
  })

  it('requires the caller to belong to a listed bot on the same host', () => {
    const bot = { hostId: 'local' as const, folderWorkspaceId: 'lead-home', chatSessionId: 'lead' }
    const caller = {
      sessionId: 'lead',
      target: { kind: 'local' as const },
      agent: 'codex',
      worktreeId: 'folder:lead-home',
      tabId: 'tab'
    }
    expect(callerHasListedBot(caller, [bot])).toBe(true)
    expect(
      callerHasListedBot({ ...caller, sessionId: 'other', worktreeId: 'folder:other' }, [bot])
    ).toBe(false)
    expect(
      callerHasListedBot({ ...caller, target: { kind: 'environment', environmentId: 'remote' } }, [
        bot
      ])
    ).toBe(false)
    expect(callerHasListedBot(caller, [])).toBe(false)
  })
})

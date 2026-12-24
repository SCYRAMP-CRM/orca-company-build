import { describe, expect, it } from 'vitest'
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import type { VoiceChatRef } from '../../contracts'
import type { VoiceLayerDeleteOutcome } from './voice-layer-host'
import { VOICE_LAYER_PRIMER_FIRST_LINE } from './voice-layer-messages'
import { VOICE_LAYER_CHAT_NAME } from './voice-layer-name'
import { sweepVoiceLayerOrphans, type VoiceLayerSweepPorts } from './voice-layer-orphan-sweep'
import type { VoiceLayerRegistryEntry } from './voice-layer-registry'
import { textRow, userRow } from './voice-layer-test-rows'

const NOW = 10_000_000_000
const CHAT: VoiceChatRef = {
  sessionId: 'chat-1',
  target: { kind: 'local' },
  agent: 'claude',
  worktreeId: 'wt',
  tabId: 'tab-1'
}

function entry(sessionId: string): VoiceLayerRegistryEntry {
  return {
    sessionId,
    target: { kind: 'local' },
    worktreeId: 'wt',
    attachedChatId: 'chat-1',
    purpose: 'session',
    createdAtMs: NOW
  }
}

function foreign(sessionId: string, ageMinutes: number, named = true): AgentSessionStatusSummary {
  return {
    sessionId,
    workspaceId: 'wt',
    agent: 'claude',
    status: 'idle',
    latestPrompt: '',
    updatedAt: NOW - ageMinutes * 60_000,
    ...(named ? { conversationName: VOICE_LAYER_CHAT_NAME, conversationNameSource: 'user' } : {})
  }
}

function ports(args: {
  registry?: VoiceLayerRegistryEntry[]
  live?: string[]
  feed?: AgentSessionStatusSummary[]
  firstMessage?: Record<string, string>
  deleteAnswer?: VoiceLayerDeleteOutcome
}) {
  let registry = [...(args.registry ?? [])]
  const deleted: string[] = []
  const closed: string[] = []
  const sweep: VoiceLayerSweepPorts = {
    host: {
      close: async (_target, sessionId) => {
        closed.push(sessionId)
      },
      delete: async (_target, sessionId) => {
        deleted.push(sessionId)
        return args.deleteAnswer ?? 'deleted'
      },
      history: async (_target, params) => ({
        ok: true,
        page: {
          sessionId: params.sessionId,
          epoch: 'e',
          direction: params.direction,
          items:
            params.direction === 'after'
              ? [
                  textRow(1, 'system', 'Started'),
                  userRow(2, 'first', args.firstMessage?.[params.sessionId] ?? '')
                ]
              : [],
          removedItemIds: [],
          submissions: [],
          window: { oldest: null, newest: null, nextCursor: { epoch: 'e', sequence: 2 } },
          hasOlder: false,
          hasNewer: false
        }
      })
    },
    registry: () => registry,
    isLive: (sessionId) => (args.live ?? []).includes(sessionId),
    removeEntry: (sessionId) => {
      registry = registry.filter((known) => known.sessionId !== sessionId)
    },
    feedSessions: async () => args.feed ?? [],
    now: () => NOW
  }
  return { sweep, deleted, closed, registry: () => registry }
}

const PRIMER = `${VOICE_LAYER_PRIMER_FIRST_LINE}\nmore`

describe('sweepVoiceLayerOrphans', () => {
  it('closes and deletes a registry entry no live brain owns, and drops the entry', async () => {
    const run = ports({ registry: [entry('orphan')] })
    const report = await sweepVoiceLayerOrphans(CHAT, run.sweep)
    expect(run.closed).toEqual(['orphan'])
    expect(run.deleted).toEqual(['orphan'])
    expect(run.registry()).toEqual([])
    expect(report.deleted).toEqual(['orphan'])
  })

  it('never touches a session owned by a live brain of this page (a second brain opening beside it)', async () => {
    const run = ports({ registry: [entry('first-brain'), entry('stale')], live: ['first-brain'] })
    await sweepVoiceLayerOrphans(CHAT, run.sweep)
    expect(run.deleted).toEqual(['stale'])
    expect(run.closed).not.toContain('first-brain')
    expect(run.registry().map((known) => known.sessionId)).toEqual(['first-brain'])
  })

  it('keeps an entry whose delete was refused or whose host cannot be reached', async () => {
    for (const deleteAnswer of ['refused', 'unreachable'] as const) {
      const run = ports({ registry: [entry('kept')], deleteAnswer })
      const report = await sweepVoiceLayerOrphans(CHAT, run.sweep)
      expect(run.registry().map((known) => known.sessionId)).toEqual(['kept'])
      expect(report.kept).toEqual([{ sessionId: 'kept', why: deleteAnswer }])
    }
  })

  it('deletes another browser’s voice layer only when it is over 90 minutes old and opens with the primer', async () => {
    const run = ports({
      feed: [
        foreign('young', 30),
        foreign('old-primer', 120),
        foreign('old-not-primer', 120),
        foreign('old-unnamed', 120, false)
      ],
      firstMessage: {
        young: PRIMER,
        'old-primer': PRIMER,
        'old-not-primer': `Please call this chat ${VOICE_LAYER_CHAT_NAME}`,
        'old-unnamed': PRIMER
      }
    })
    const report = await sweepVoiceLayerOrphans(CHAT, run.sweep)
    expect(run.deleted).toEqual(['old-primer'])
    expect(report.foreignKept.map((kept) => kept.sessionId).sort()).toEqual([
      'old-not-primer',
      'young'
    ])
  })
})

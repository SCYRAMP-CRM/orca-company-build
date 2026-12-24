// A scripted stand-in for the Orca host, for the Subscription brain's tests. Each message plays its
// reply as the real host shapes it: own `orca:` row, a provider-keyed turn row, then rows that grow.
import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { VoiceModeSettings, VoiceModeSettingsStore } from '../../contracts'
import { parseVoiceAction, VOICE_ACTION_SPECS } from '../voice-action-catalog'
import { createVoiceDataFraming } from '../voice-data-framing'
import { voiceLayerInstructions } from '../voice-layer-instructions'
import type { VoiceLayerBrainPorts } from './voice-layer-brain'
import type { VoiceLayerHost, VoiceLayerReader } from './voice-layer-host'
import { submission, textRow, toolRow, turnRow, userRow } from './voice-layer-test-rows'

export type FakeReply = {
  chunks?: string[]
  reasoning?: string
  /** Inserts a tool-call row after this many chunks. */
  toolAfterChunk?: number
  /** Keeps the turn running until `release()`. */
  hold?: boolean
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export function createFakeVoiceLayerEnv(script: (text: string, index: number) => FakeReply) {
  let sequence = 1
  let items: AgentJournalRenderItem[] = []
  let submissions = [submission('none', 0)]
  let working = false
  let version = 0
  const waiters = new Set<() => void>()
  const wake = (): void => Array.from(waiters).forEach((resolve) => resolve())
  // Like the host: work is owed from a message's admission until its own turn ended.
  let repliesInProgress = 0
  const upsert = (row: AgentJournalRenderItem): void => {
    items = [...items.filter((item) => item.itemId !== row.itemId), row]
    working = repliesInProgress > 0
    version += 1
    wake()
  }
  const sends: { text: string; queue: boolean; id: string }[] = []
  const released: boolean[] = []
  const calls = { stop: 0, rejected: 0, setAsk: 0, close: 0, deleted: 0, released }
  const permission = { summary: 'ask', options: 'ask' }
  let gone = false
  let onGone = (): void => {}
  let releaseHeld = (): void => {}
  let holds = 0
  let releases = 0
  let chain: Promise<void> = Promise.resolve()

  const play = async (id: string, text: string, index: number): Promise<void> => {
    const reply = script(text, index)
    await tick()
    repliesInProgress += 1
    submissions = [...submissions, submission(id, sequence)]
    sequence += 1
    upsert(userRow(sequence++, id, text))
    await tick()
    const turnSequence = sequence++
    upsert(turnRow(turnSequence, 'running'))
    if (reply.reasoning !== undefined) {
      await tick()
      upsert(textRow(sequence++, 'reasoning', reply.reasoning))
    }
    const textSequence = sequence++
    let text_ = ''
    for (const [chunkIndex, chunk] of (reply.chunks ?? []).entries()) {
      await tick()
      text_ += chunk
      upsert(textRow(textSequence, 'assistant', text_))
      if (reply.toolAfterChunk === chunkIndex + 1) {
        await tick()
        upsert(toolRow(sequence++))
      }
    }
    if (reply.hold) {
      holds += 1
      if (releases < holds) {
        await new Promise<void>((resolve) => (releaseHeld = resolve))
      }
    }
    await tick()
    repliesInProgress -= 1
    upsert(turnRow(turnSequence, 'completed'))
  }

  const host: VoiceLayerHost = {
    supports: async () => true,
    createSupport: async () => ({ supported: true }),
    modelCatalog: async () => [{ id: 'haiku', label: 'Haiku', isDefault: false, efforts: [] }],
    create: async () => ({
      ok: true,
      replayed: false,
      fence: 2,
      cursor: { epoch: 'e', sequence: 0 },
      value: {
        sessionId: 'aux',
        fence: 2,
        unconfirmedClientMessageIds: [],
        page: {
          sessionId: 'aux',
          epoch: 'e',
          direction: 'tail',
          items: [],
          removedItemIds: [],
          submissions: [],
          window: { oldest: null, newest: null, nextCursor: { epoch: 'e', sequence: 0 } },
          hasOlder: false,
          hasNewer: false
        }
      }
    }),
    rename: async () => {},
    send: async (_target, _sessionId, text, _fence, queue) => {
      const id = `m${sends.length + 1}`
      sends.push({ text, queue, id })
      const index = sends.length - 1
      // A queued message waits for the running reply, as the host holds it as a card.
      chain = queue ? chain.then(() => play(id, text, index)) : play(id, text, index)
      return { clientMessageId: id, queuedMessageId: null }
    },
    readOptions: async () => ({ permissionMode: permission.options }),
    setPermissionAsk: async () => {
      calls.setAsk += 1
    },
    stop: async () => {
      calls.stop += 1
    },
    rejectPrompt: async () => {
      calls.rejected += 1
    },
    close: async () => {
      calls.close += 1
    },
    delete: async () => {
      calls.deleted += 1
      return 'deleted'
    },
    history: async () => {
      throw new Error('not used')
    },
    acknowledge: () => {},
    restoreSelection: async () => {},
    statusSummary: () => ({
      sessionId: 'aux',
      workspaceId: 'wt',
      agent: 'claude',
      status: 'idle',
      latestPrompt: '',
      updatedAt: 0,
      permissionMode: permission.summary
    })
  }

  const reader: VoiceLayerReader = {
    state: () => ({ items, submissions, working, fence: 2, cursor: { epoch: 'e', sequence } }),
    version: () => version,
    changedSince: (seen, signal) =>
      version !== seen || signal?.aborted
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            const done = (): void => {
              waiters.delete(done)
              resolve()
            }
            waiters.add(done)
            signal?.addEventListener('abort', done, { once: true })
          }),
    liveText: async () => true,
    wake,
    stop: wake
  }

  const ports: VoiceLayerBrainPorts = {
    host,
    startReader: () => reader,
    watchPresence: (args) => {
      onGone = args.onGone
      return { gone: () => gone, stop: () => {} }
    },
    lastTabOfChatGroup: () => null,
    restoreSelectionAfterCreate: false,
    register: () => {},
    release: (_sessionId, deleted) => calls.released.push(deleted),
    wording: () => ({
      framing: createVoiceDataFraming(),
      instructions: voiceLayerInstructions,
      specs: VOICE_ACTION_SPECS
    }),
    parseAction: parseVoiceAction
  }

  return {
    ports,
    sends,
    calls,
    permission,
    /** The marker the primer handed the model. */
    marker: (): string => /@act-[0-9a-f]{32}/.exec(sends[0]?.text ?? '')?.[0] ?? '',
    release: () => {
      releases += 1
      releaseHeld()
    },
    closeFromOutside: () => {
      gone = true
      onGone()
    },
    waitForChunks: async (count: number): Promise<void> => {
      for (let round = 0; round < 50 && version < count; round += 1) {
        await tick()
      }
    }
  }
}

export function fakeSettings(): VoiceModeSettingsStore {
  const settings: VoiceModeSettings = {
    layer: 'subscription-claude',
    acceptedLayers: ['subscription-claude'],
    acceptedCrossProviderLayers: [],
    cloudSpeechAccepted: false,
    anthropicModel: 'claude-haiku-5-5',
    subscriptionClaudeModel: null,
    subscriptionCodexModel: null,
    sttEngine: 'web-speech',
    ttsEngine: 'speech-synthesis',
    ttsVoiceId: null,
    lang: null,
    speechRate: 1,
    headphones: false,
    idleEndMinutes: 5
  }
  return { get: () => settings, set: () => {}, subscribe: () => () => {} }
}

// Read-only probes of the Subscription brain's measurement harness (see voice-layer-bench.ts).
import { chatPaneKey } from '../../../../../../../shared/agent-session/view/chat-pane-address'
import { getStructuredAgentSessionTurnCompletionFeed } from '@/runtime/native-chat/status/structured-agent-session-turn-completion-feed'
import { useAppStore } from '@/store/index'
import {
  ownWorkspaceEntries,
  ownWorkspaceValues
} from '@/lib/workspace/ownership/own-workspace-entries'
import { isVoiceLayerAuxiliarySession } from '../voice-layer-auxiliary-sessions'
import { createVoiceLayerBrain } from '../voice-layer-brain'
import { defaultVoiceLayerPorts } from '../voice-layer-default-ports'
import { carriesVoiceLayerName } from '../voice-layer-name'
import { cleanUpVoiceLayerOrphans } from '../voice-layer-orphan-cleanup'
import { readVoiceLayerReply } from '../voice-layer-reply-rows'
import { benchChatRef, benchState, settingsStore } from './voice-layer-bench-run'

/** The auxiliary session's rows, reduced to their shapes, for checking what the reader sees. */
export function benchRows(): unknown {
  const state = benchState.run?.reader?.state()
  return state
    ? {
        fence: state.fence,
        items: state.items.map((item) => ({
          itemId: item.itemId,
          sequence: item.sequence,
          kind: item.body.kind,
          role: item.body.kind === 'message' ? item.body.role : undefined,
          agentId: item.agentId,
          turn:
            item.body.kind === 'turn'
              ? { state: item.body.state, userItemId: item.body.userItemId }
              : undefined,
          text:
            item.body.kind === 'message'
              ? item.body.blocks
                  .map((b) => (b.type === 'text' ? b.text : `[${b.type}]`))
                  .join('')
                  .slice(0, 160)
              : undefined
        })),
        submissions: state.submissions.map((s) => ({
          clientMessageId: s.clientMessageId,
          queuedMessageId: s.queuedMessageId,
          dispatchState: s.dispatchState,
          submittedSequence: s.submittedSequence,
          answeredInTurn: s.answeredInTurn
        }))
      }
    : null
}

export async function benchCleanup(sessionId: string): Promise<{ ranMs: number }> {
  const chat = benchChatRef(sessionId)
  if (!chat) {
    throw new Error('chat tab not found in this page')
  }
  const startedAt = performance.now()
  await cleanUpVoiceLayerOrphans(chat)
  return { ranMs: performance.now() - startedAt }
}

export async function benchCatalog(sessionId: string): Promise<unknown> {
  const chat = benchChatRef(sessionId)
  if (!chat) {
    throw new Error('chat tab not found in this page')
  }
  const host = defaultVoiceLayerPorts().host
  const read = async (agent: 'claude' | 'codex') =>
    (await host.modelCatalog(chat.target, agent, chat.worktreeId)).map((option) => ({
      id: option.id,
      isDefault: option.isDefault,
      efforts: option.efforts.map((effort) => effort.value),
      defaultEffort: option.defaultEffort
    }))
  return { claude: await read('claude').catch(String), codex: await read('codex').catch(String) }
}

export function benchLastView(ownRowOnly: boolean): unknown {
  const state = benchState.run?.reader?.state()
  return state && benchState.lastSent
    ? {
        lastSent: benchState.lastSent,
        working: Reflect.get(state, 'working'),
        view: readVoiceLayerReply(state, benchState.lastSent, { ownRowOnly })
      }
    : null
}

/** Which tab each group of the chat's workspace shows, from this page's store. */
export function benchSelection(sessionId: string): unknown {
  const state = useAppStore.getState()
  const worktreeId = ownWorkspaceEntries(state.unifiedTabsByWorktree).find(([, tabs]) =>
    tabs.some((tab) => tab.entityId === sessionId)
  )?.[0]
  if (!worktreeId) {
    return null
  }
  const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  return (state.groupsByWorktree[worktreeId] ?? []).map((group) => {
    const shown = tabs.find((tab) => tab.id === group.activeTabId)
    return {
      shows: !shown
        ? null
        : shown.entityId === sessionId
          ? 'the chat'
          : carriesVoiceLayerName({ conversationName: shown.label, conversationNameSource: 'user' })
            ? 'a voice layer tab'
            : shown.label,
      tabCount: group.tabOrder.length
    }
  })
}

export async function benchAvailability(args: {
  sessionId: string
  agent: 'claude' | 'codex'
}): Promise<unknown> {
  const chat = benchChatRef(args.sessionId)
  if (!chat) {
    throw new Error('chat tab not found in this page')
  }
  const host = defaultVoiceLayerPorts().host
  const support = await host
    .createSupport(chat.target, chat.worktreeId, args.agent)
    .catch((error: unknown) => String(error))
  const brain = createVoiceLayerBrain({
    agent: args.agent,
    settings: settingsStore({}),
    options: { purpose: 'speed-test' },
    ports: defaultVoiceLayerPorts()
  }).brain
  return { support, availability: await brain.availability(chat) }
}

let attentionEdges: { type: string; outcome?: string; quiet?: boolean }[] = []
let stopAttentionWatch: (() => void) | null = null

/** Starts counting the host's turn-completion edges for the open brain's auxiliary session. */
export function benchWatchAttention(): void {
  const current = benchState.run
  const auxId = current?.diagnostics().auxSessionId
  if (!current || !auxId) {
    return
  }
  stopAttentionWatch?.()
  attentionEdges = []
  const feed = getStructuredAgentSessionTurnCompletionFeed(current.chat.target)
  const stopFeed = feed.activate()
  const stopListen = feed.subscribe((edge) => {
    if (edge.type === 'completion' && edge.completion.sessionId === auxId) {
      attentionEdges.push({
        type: 'completion',
        outcome: edge.completion.outcome,
        ...(edge.completion.quiet ? { quiet: true } : {})
      })
    } else if (edge.type === 'prompt' && edge.prompt.sessionId === auxId) {
      attentionEdges.push({ type: 'prompt' })
    }
  })
  stopAttentionWatch = () => {
    stopListen()
    stopFeed()
  }
}

/** The edges seen so far, and whether this page marked the auxiliary chat unread. */
export function benchAttention(): unknown {
  const auxId = benchState.run?.diagnostics().auxSessionId
  const state = useAppStore.getState()
  const auxTab = auxId
    ? ownWorkspaceValues(state.unifiedTabsByWorktree)
        .flat()
        .find((tab) => tab.entityId === auxId)
    : undefined
  return {
    edges: attentionEdges,
    unreadPane: auxId ? Boolean(state.unreadAgentCompletionPanes[chatPaneKey(auxId)]) : null,
    unreadTab: auxTab ? Boolean(state.unreadTerminalTabs[auxTab.id]) : null,
    isAuxiliary: auxId
      ? isVoiceLayerAuxiliarySession(auxId, benchState.run?.chat.target ?? null)
      : null
  }
}

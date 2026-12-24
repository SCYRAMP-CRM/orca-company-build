// Read-owner state transitions -> change-log lines and agent events. The state is cursor-qualified
// and re-sent whole on reconnect, so deriving from it (not from lossy edges) cannot miss a turn end.
import type { VoiceAgentEvent } from '../contracts'
import type { StructuredAgentSessionState } from '../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type { AgentSessionStatusSummary } from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnLifecycle } from '../../../../../shared/agent-session/journal/agent-journal-turn-lifecycle'
import { isRootAgentJournalItem } from '../../../../../shared/agent-session/journal/agent-session-journal-producer'
import { latestReplyText, notTheUserKind } from './voice-bridge-digest'
import {
  approvalSummary,
  openAsyncQuestion,
  pendingPromptItems,
  pendingRequestFromItem
} from './voice-bridge-requests'
import { redactVoiceText } from './voice-redaction'

const LINE_TEXT_CHARS = 160

export type VoiceObservedChange = {
  events: VoiceAgentEvent[]
  lines: string[]
  /** Something the digest summarises changed (turn end, new request, epoch or fence). */
  digestStale: boolean
  /** The epoch or fence moved: the presented ledger and the change log restart. */
  reset: boolean
}

type Seen = { revision: number; logged: boolean; resolution?: string }

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return redactVoiceText(
    flat.length > LINE_TEXT_CHARS ? `${flat.slice(0, LINE_TEXT_CHARS)}...` : flat
  )
}

function messageText(item: AgentJournalRenderItem): string {
  if (item.body.kind !== 'message') {
    return ''
  }
  return item.body.blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join(' ')
    .trim()
}

/** The line an item earns the first time it is worth one, or null (not yet, or never). */
function itemLine(item: AgentJournalRenderItem): string | null {
  const { body } = item
  // Only these kinds earn a line; every other kind (turn records, cards, notes) is silent.
  if (body.kind === 'message') {
    const text = messageText(item)
    if (body.role === 'user') {
      const kind = notTheUserKind(item)
      return text ? `${kind ? `[not the user: ${kind}]` : 'User'}: ${clip(text)}` : null
    }
    return body.role === 'assistant' && body.completedAt !== undefined && text
      ? `Agent replied: ${clip(text)}`
      : null
  }
  if (body.kind === 'tool-call') {
    return `Agent used ${clip(body.name)}`
  }
  if (body.kind === 'diff') {
    return `Agent edited ${clip(body.path)}`
  }
  if (body.kind === 'approval') {
    return `Agent asked for permission: ${clip(approvalSummary(body))}`
  }
  if (body.kind === 'question') {
    return `Agent asked: ${clip(body.question)}`
  }
  return body.kind === 'status' && body.failure ? `Error: ${clip(body.text)}` : null
}

export function turnOutcome(
  turn: AgentJournalTurnLifecycle
): 'success' | 'failure' | 'cancelled' | 'other' | null {
  if (turn.steered || turn.outcome === 'superseded') {
    return null
  }
  if (turn.outcome === 'success') {
    return 'success'
  }
  if (turn.outcome === 'failure' || turn.state === 'interrupted') {
    return 'failure'
  }
  return turn.outcome === 'cancellation' ? 'cancelled' : 'other'
}

export type VoiceBridgeObserver = {
  /** First look at the chat: everything already there is old news, except a pending request. */
  baseline(state: StructuredAgentSessionState, status: AgentSessionStatusSummary | undefined): void
  update(
    state: StructuredAgentSessionState,
    status: AgentSessionStatusSummary | undefined
  ): VoiceObservedChange
  /** Marks a turn as told, from whichever source told it first. */
  claimTurn(turnId: string): boolean
}

export function createVoiceBridgeObserver(): VoiceBridgeObserver {
  const seen = new Map<string, Seen>()
  const toldTurns = new Set<string>()
  const toldRequests = new Set<string>()
  let epoch: string | null = null
  let fence: number | null = null

  const markAll = (items: readonly AgentJournalRenderItem[]): void => {
    for (const item of items) {
      seen.set(item.itemId, {
        revision: item.revision,
        logged: true,
        resolution: resolutionOf(item)
      })
    }
  }

  let baselined = false
  // A chat not read yet has no state at connect: its first loaded snapshot is the baseline.
  const baseline = (state: StructuredAgentSessionState): void => {
    if (baselined || state.epoch === null) {
      return
    }
    baselined = true
    epoch = state.epoch
    fence = state.fence
    markAll(state.items)
    const turn = state.latestTurn?.turn
    if (turn && turn.state !== 'running') {
      toldTurns.add(turn.turnId)
    }
  }

  return {
    baseline,
    claimTurn(turnId) {
      if (toldTurns.has(turnId)) {
        return false
      }
      toldTurns.add(turnId)
      return true
    },
    update(state, status) {
      const change: VoiceObservedChange = {
        events: [],
        lines: [],
        digestStale: false,
        reset: false
      }
      if (!baselined) {
        baseline(state)
        change.digestStale = baselined
      }
      if (baselined && (state.epoch !== epoch || state.fence !== fence)) {
        change.reset = epoch !== null || fence !== null
        change.digestStale = true
        epoch = state.epoch
        fence = state.fence
        if (change.reset) {
          seen.clear()
          markAll(state.items)
        }
      }
      for (const item of state.items) {
        if (!isRootAgentJournalItem(item)) {
          continue
        }
        const before = seen.get(item.itemId)
        const resolution = resolutionOf(item)
        if (!before || !before.logged) {
          const line = itemLine(item)
          seen.set(item.itemId, { revision: item.revision, logged: line !== null, resolution })
          if (line) {
            change.lines.push(line)
          }
          continue
        }
        if (resolution && before.resolution !== resolution && resolution !== 'pending') {
          change.lines.push(
            resolution === 'resolved' ? 'The request was answered.' : 'The request was cancelled.'
          )
          change.digestStale = true
        }
        seen.set(item.itemId, { ...before, revision: item.revision, resolution })
      }
      for (const prompt of pendingPromptItems(state)) {
        if (!toldRequests.has(prompt.itemId)) {
          toldRequests.add(prompt.itemId)
          const request = pendingRequestFromItem(prompt)
          change.events.push({
            type: request.kind === 'approval' ? 'needs-approval' : 'needs-answer',
            request
          })
          change.digestStale = true
        }
      }
      const asked = openAsyncQuestion(state, status)
      if (asked && !toldRequests.has(asked.itemId)) {
        toldRequests.add(asked.itemId)
        change.events.push({
          type: 'needs-answer',
          request: {
            kind: 'async-question',
            requestId: asked.itemId,
            prompt: redactVoiceText(asked.text)
          }
        })
        change.digestStale = true
      }
      const turn = state.latestTurn?.turn
      if (
        turn &&
        turn.state !== 'running' &&
        state.working !== true &&
        !toldTurns.has(turn.turnId)
      ) {
        toldTurns.add(turn.turnId)
        const outcome = turnOutcome(turn)
        change.digestStale = true
        if (outcome) {
          change.lines.push(`The agent finished its turn (${outcome}).`)
          change.events.push({
            type: 'turn-finished',
            outcome,
            replyText: latestReplyText(state.items)
          })
        }
      }
      return change
    }
  }
}

function resolutionOf(item: AgentJournalRenderItem): string | undefined {
  return item.body.kind === 'approval' || item.body.kind === 'question'
    ? item.body.resolution.state
    : undefined
}

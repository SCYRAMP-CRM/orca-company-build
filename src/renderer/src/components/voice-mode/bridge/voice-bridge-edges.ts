// Completion edges are only wake-ups: wait until the read owner's cursor (same epoch) reaches the
// edge's journal position, or 2 s, then fall back to the status summary's last words.
import type { VoiceAgentEvent } from '../contracts'
import type { StructuredAgentSessionState } from '../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type { AgentSessionStatusSummary } from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionAttentionEdge } from '../../../../../shared/agent-session/view/agent-session-attention'
import type { VoiceClock } from './voice-bridge-ports'
import { shortReplyText } from './voice-bridge-digest'

export const EDGE_WAIT_MS = 2_000

type Completion = Extract<AgentSessionAttentionEdge, { type: 'completion' }>

export type VoiceEdgeWaiter = {
  add(edge: Completion): void
  settle(nowMs: number): void
}

export function createVoiceEdgeWaiter(input: {
  clock: VoiceClock
  state(): StructuredAgentSessionState
  status(): AgentSessionStatusSummary | undefined
  /** True when no source told this turn yet (and marks it told). */
  claimTurn(turnId: string): boolean
  emit(event: Extract<VoiceAgentEvent, { type: 'turn-finished' }>): void
  active(): boolean
}): VoiceEdgeWaiter {
  let waiting: { edge: Completion; deadline: number }[] = []

  const reached = (edge: Completion, state: StructuredAgentSessionState): boolean => {
    const wanted = edge.completion.journalCursor
    const cursor = state.cursor
    return !wanted || (cursor?.epoch === wanted.epoch && cursor.sequence >= wanted.sequence)
  }

  const settle = (nowMs: number): void => {
    const state = input.state()
    const turn = state.latestTurn?.turn
    waiting = waiting.filter(({ edge, deadline }) => {
      if (
        reached(edge, state) &&
        turn?.turnId === edge.completion.turnId &&
        turn.state !== 'running'
      ) {
        // The state shows the turn's end: the state-derived event is the one told.
        return false
      }
      if (nowMs < deadline) {
        return true
      }
      if (input.claimTurn(edge.completion.turnId)) {
        const { outcome } = edge.completion
        input.emit({
          type: 'turn-finished',
          outcome:
            outcome === 'cancellation'
              ? 'cancelled'
              : outcome === 'failure'
                ? 'failure'
                : 'success',
          replyText: shortReplyText(input.status()?.lastAssistantMessage ?? '')
        })
      }
      return false
    })
  }

  return {
    add(edge) {
      if (edge.completion.outcome === 'superseded') {
        return
      }
      waiting.push({ edge, deadline: input.clock.now() + EDGE_WAIT_MS })
      input.clock.after(EDGE_WAIT_MS, () => {
        if (input.active()) {
          settle(input.clock.now())
        }
      })
    },
    settle
  }
}

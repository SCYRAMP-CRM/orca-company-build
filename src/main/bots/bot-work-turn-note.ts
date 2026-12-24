// The line a turn from a conversation with live work carries: which worker to send follow-ups to.
import {
  sessionWorkerIsRunning,
  type OrchestrationSessionWorkerState
} from '../../shared/orchestration-session-workers'
import type { BotWorkCheck } from './bot-work-types'
import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'

const STATE_WORDS: Record<OrchestrationSessionWorkerState, string> = {
  working: 'still working',
  completed: 'finished',
  failed: 'finished with a failure',
  stopped: 'no longer running',
  unverifiable: 'out of contact'
}

/** One line, at most 120 characters; nothing in it reads as Orca's own brackets, quotes or code. */
export function cleanBotWorkText(text: string): string {
  return sliceAtCodeUnitLimit(text.replace(/[[\]`"\s]+/g, ' ').trim(), 120)
}

export function botWorkTurnNote({ row, worker, workspace }: BotWorkCheck): string {
  if (!worker) {
    return `[Orca: this conversation's code work belongs to worker dispatch:${row.dispatchId}, whose state can't be read now. Send follow-ups to that Dispatch through Orca MCP. A new, unrelated request may start a new worker.]`
  }
  const where = workspace ? ` in ${cleanBotWorkText(workspace.name)}` : ''
  const on = worker.hostName ? ` on ${cleanBotWorkText(worker.hostName)}` : ''
  const who = `worker "${cleanBotWorkText(worker.title)}"${worker.agent ? ` (${worker.agent})` : ''}${where}${on}, ${worker.idle ? 'idle' : STATE_WORDS[worker.state]}`
  if (worker.host !== 'local' && !sessionWorkerIsRunning(worker)) {
    // A paired server refuses `send` to a finished worker.
    const worktree = worker.worktreeId ? ` (${worker.worktreeId})` : ''
    const host = cleanBotWorkText(worker.hostName ?? worker.host)
    return `[Orca: this conversation's code work belongs to ${who}. Its server takes no follow-ups for it. Use Orca MCP to start a new supervised worker in its workspace${worktree} on ${host}.]`
  }
  return `[Orca: this conversation's code work belongs to ${who}. Use Orca MCP to send follow-ups to dispatch:${worker.dispatchId}. A new, unrelated request may start a new worker.]`
}

import type { Bot } from '../../../../../../../../shared/bot-types'
import { botOfHomeWorkspace } from '../../../../../../../../shared/bots/bot-homes'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../../../shared/execution-host/execution-host'
import { getStructuredAgentSessionHost } from '../../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  terminalWorkerControlAuthority,
  type TerminalWorkerControlAuthority
} from '../../../../../../../mcp-servers/terminal/terminal-worker-control-authority'
import type { OrchestrationDb } from '../../../../../../orchestration/db/orchestration-db'

/** Before a PTY is bound, the admitted Dispatch is the only source of its worker's caller. */
export function workerTerminalControl(
  runtime: {
    bots: {
      enabled(): boolean
      list(): readonly Pick<Bot, 'id' | 'folderWorkspaceId' | 'paused'>[]
    }
  },
  db: OrchestrationDb,
  dispatchId: string,
  workspaceOf = (sessionId: string) => {
    const location =
      getStructuredAgentSessionHost()?.deps?.store.getConversation(sessionId)?.location
    return location?.executionHostId === LOCAL_EXECUTION_HOST_ID ? location.workspaceId : undefined
  }
): TerminalWorkerControlAuthority | undefined {
  const seen = new Set<string>()
  let id: string | null = dispatchId
  while (id && !seen.has(id) && seen.size < 100) {
    seen.add(id)
    const dispatch = db.getDispatchContextById(id)
    if (!dispatch) {
      return undefined
    }
    const sessionId = dispatch.creator_orca_session_id
    if (sessionId) {
      const workspaceId = workspaceOf(sessionId)
      if (!workspaceId) {
        return undefined
      }
      const bot = botOfHomeWorkspace(runtime.bots.list(), workspaceId)
      if (bot) {
        return runtime.bots.enabled() && !bot.paused
          ? terminalWorkerControlAuthority(db, dispatchId, bot.id)
          : undefined
      }
    }
    id = dispatch.creator_dispatch_id
  }
  return undefined
}

import { BoundedMap } from '../../../shared/collections/bounded-map'
import {
  ORCA_ORCHESTRATION_WAIT_COMMAND,
  ORCA_ORCHESTRATION_WORKER_START_COMMAND,
  runsOrcaOrchestrationWait,
  runsOrcaOrchestrationWorkerStart
} from '../../../shared/cli/orca-cli-invocations'
import {
  claudeRecord,
  claudeToolUses,
  readClaudeMessageEnvelope,
  type ClaudeToolUse
} from '../structured/journal/claude-structured-item-translation'

export type ClaudeOrchestrationCall = { toolName: string; input: string }

export function claudeOrchestrationCall(tool: ClaudeToolUse): ClaudeOrchestrationCall | undefined {
  const input = claudeRecord(tool.input)
  const cmd = input?.command
  if (
    runsOrcaOrchestrationWait(cmd) ||
    (tool.name === 'mcp__orca-control__check_mail' && input?.wait === true)
  ) {
    return { toolName: tool.name, input: ORCA_ORCHESTRATION_WAIT_COMMAND }
  }
  if (runsOrcaOrchestrationWorkerStart(cmd) || tool.name === 'mcp__orca-control__start_worker') {
    return { toolName: tool.name, input: ORCA_ORCHESTRATION_WORKER_START_COMMAND }
  }
  return undefined
}

/** Recognized orchestration calls, by tool_use_id, until their provider task starts. */
export class ClaudeAgentWaitCalls {
  // A foreground call never starts a task (or is moved to the background later), so bound what waits for one.
  private readonly pending = new BoundedMap<string, ClaudeOrchestrationCall>({ maxEntries: 256 })

  observe(message: Record<string, unknown>): void {
    const envelope = readClaudeMessageEnvelope(message)
    for (const tool of envelope ? claudeToolUses(envelope) : []) {
      const call = claudeOrchestrationCall(tool)
      if (call) {
        this.pending.set(tool.id, call)
      }
    }
  }

  take(toolUseId: string | undefined): ClaudeOrchestrationCall | undefined {
    if (toolUseId === undefined) {
      return undefined
    }
    const call = this.pending.get(toolUseId)
    this.pending.delete(toolUseId)
    return call
  }

  clear(): void {
    this.pending.clear()
  }
}

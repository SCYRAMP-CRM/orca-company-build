import type { AgentErrorCode } from '../../shared/agents/agents-contract'
import type { AGENTS_ACCESS_REFRESH } from '../../shared/agents/agents-access-refresh'

/** A refusal the Agents page can show by `code`; mapped to the RPC error code unchanged. */
export class AgentsError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
    readonly data?: { reason: typeof AGENTS_ACCESS_REFRESH }
  ) {
    super(message)
    this.name = 'AgentsError'
  }
}

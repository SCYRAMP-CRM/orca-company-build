import { provisionOrcaControlCaller } from '../../../mcp-servers/orca-control-caller'
import { isLookAroundControlServer } from '../../../mcp-servers/orca-control-server'
import type { CodexStructuredLaunch } from '../session-lifecycle/codex-structured-session-state'

export async function codexControlCallerThreadConfig(
  launch: Pick<CodexStructuredLaunch, 'threadConfig' | 'orcaControl' | 'env' | 'commandEnv'>,
  sessionId: string,
  live: AbortSignal
): Promise<Record<string, unknown> | undefined> {
  const { orcaControl, threadConfig } = launch
  if (!orcaControl) {
    return threadConfig
  }
  const { server, botId } = orcaControl
  const controlKey = `mcp_servers.${server.name}`
  const lookAround = isLookAroundControlServer(server)
  if (
    threadConfig?.[`${controlKey}.command`] !== server.command ||
    threadConfig[`${controlKey}.env`] !== server.env
  ) {
    if (lookAround) {
      throw new Error('Look around could not configure its restricted MCP server.')
    }
    return threadConfig
  }
  const carrier = await provisionOrcaControlCaller(
    server,
    { sessionId, botId },
    { ...launch.env, ...launch.commandEnv },
    live
  )
  if (lookAround && !carrier) {
    throw new Error('Look around could not authorize its restricted MCP server.')
  }
  return carrier
    ? { ...threadConfig, [`${controlKey}.env`]: carrier.env }
    : { ...threadConfig, [`${controlKey}.enabled`]: false }
}

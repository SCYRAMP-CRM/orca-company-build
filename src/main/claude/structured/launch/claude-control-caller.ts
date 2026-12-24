import { provisionOrcaControlCaller } from '../../../mcp-servers/orca-control-caller'
import { isLookAroundControlServer } from '../../../mcp-servers/orca-control-server'
import type { ClaudeStreamJsonLaunch } from '../../claude-stream-json-connection'
import type { ClaudeStructuredLaunch } from './claude-structured-launch-types'

export async function claudeControlCallerOptions(
  options: ClaudeStreamJsonLaunch['options'],
  control: ClaudeStructuredLaunch['orcaControl'],
  sessionId: string
): Promise<{ options: ClaudeStreamJsonLaunch['options']; withdraw?: () => void }> {
  if (!control || !options.mcpServers) {
    return { options }
  }
  const { server, botId, callerEnv } = control
  const lookAround = isLookAroundControlServer(server)
  const config = options.mcpServers[server.name]
  if (config?.type !== 'stdio' || config.env !== server.env) {
    if (lookAround) {
      throw new Error('Look around could not configure its restricted MCP server.')
    }
    return { options }
  }
  const carrier = await provisionOrcaControlCaller(server, { sessionId, botId }, callerEnv)
  const mcpServers = { ...options.mcpServers }
  if (!carrier) {
    if (lookAround) {
      throw new Error('Look around could not authorize its restricted MCP server.')
    }
    delete mcpServers[server.name]
    return { options: { ...options, mcpServers } }
  }
  mcpServers[server.name] = { ...config, env: carrier.env }
  return { options: { ...options, mcpServers }, withdraw: carrier.withdraw }
}

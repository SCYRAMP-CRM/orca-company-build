import { claudeExplicitMcpServerNames, claudeOwnServerNames } from '../../../bots/bot-tools-claude'
import { deliverHostMcpServers } from '../../../mcp-servers/session-host-mcp-delivery'
import {
  isFirstPartyOrcaControlServer,
  isLookAroundControlServer
} from '../../../mcp-servers/orca-control-server'
import type { SessionMcpTools } from '../../../mcp-servers/session-mcp-tools'
import type { LinkedSkillFloor } from '../../../native-chat/native-chat-skill-roots'
import type { StructuredAgentLaunchBasis } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import { forgetClaudeNeedsAuth } from '../../configuration/claude-needs-auth-cache'
import { claudeBotSessionOptions } from './claude-bot-session-options'
import type { ClaudeLaunchFlags } from './claude-structured-launch-flags'

export async function claudeMcpRegistration({
  basis,
  linked,
  tools,
  flags,
  cwd,
  launchHome,
  env,
  config
}: {
  basis: Pick<StructuredAgentLaunchBasis, 'record' | 'instructions' | 'readOnly'>
  linked: readonly LinkedSkillFloor[]
  tools: SessionMcpTools
  flags: ClaudeLaunchFlags
  cwd: string
  launchHome: string
  env: NodeJS.ProcessEnv
  config: Parameters<typeof claudeExplicitMcpServerNames>[0]
}) {
  const refused = flags.refused.mcpConfig
  const offered = refused ? tools.beside(tools.hostNames).tools : tools
  const control = offered.servers.find(isFirstPartyOrcaControlServer)
  const lookAround = basis.readOnly === 'look-around'
  if (lookAround && control && (refused || !isLookAroundControlServer(control))) {
    throw new Error('Look around could not start its restricted MCP server.')
  }
  const ownNames =
    !lookAround && !refused && (offered.hostNames.size > 0 || control)
      ? (
          await Promise.all([
            claudeOwnServerNames(env.CLAUDE_CONFIG_DIR?.trim() || null, cwd, {
              homeDir: process.platform === 'win32' ? env.USERPROFILE : env.HOME,
              customOauth: env.CLAUDE_CODE_CUSTOM_OAUTH_URL
            }),
            claudeExplicitMcpServerNames(config, cwd)
          ])
        ).flat()
      : []
  const delivered = await deliverHostMcpServers(
    basis.record.sessionId,
    'Claude Code',
    offered,
    async () => ownNames
  )
  void forgetClaudeNeedsAuth(launchHome, delivered.hostNames)
  const botOptions = await claudeBotSessionOptions(basis, linked, delivered, flags)
  const orcaControl =
    control &&
    'command' in control &&
    botOptions.mcpServers?.[control.name] &&
    !ownNames.includes(control.name)
      ? {
          server: control,
          botId: delivered.botId,
          callerEnv: { ...delivered.env, ...delivered.commandEnv }
        }
      : undefined
  // The built-in bot server lives among the bot's own tools, outside the host-list name filter.
  if (control && !orcaControl) {
    delete botOptions.mcpServers?.[control.name]
  }
  return { delivered, botOptions, orcaControl }
}

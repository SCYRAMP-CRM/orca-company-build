// An ACP agent's bot tools reach it as the `mcpServers` of the session it opens or reopens, sent over
// stdin, so they need no folder trust or config file, and a session started anywhere else never sees them.
import type { McpServer } from '../acp/generated/acp-protocol.generated'
import { acpMcpServer, withAbsoluteMcpCommands } from '../acp/launch/acp-mcp-server'
import { wrapAntigravityAcpMcpServers } from '../antigravity/antigravity-acp-mcp-servers'
import type { SessionMcpTools } from '../mcp-servers/session-mcp-tools'
import { mcpServerSetKey } from '../mcp-servers/mcp-server-set-key'
import {
  isFirstPartyOrcaControlServer,
  ORCA_CONTROL_NAME
} from '../mcp-servers/orca-control-server'
import { provisionOrcaControlCaller } from '../mcp-servers/orca-control-caller'

export type AcpControlMcp = (
  sessionId: string,
  callerEnv: Readonly<Record<string, string>>,
  live: AbortSignal
) => Promise<McpServer[]>

/** A launch's servers: Orca's (none when its tools are off) beside the agent's own, Orca's winning
 *  a shared name. `toolsKey` keys only Orca's; none when the agent's own couldn't be read (`ownRead`
 *  false: their names decide which of Orca's it gets), so no launch compares an unknown set. */
export async function acpLaunchServers(
  tools: SessionMcpTools,
  own: readonly McpServer[],
  toolsOff: unknown,
  ownRead: boolean,
  launchContext?: {
    agent: string
    dataDirectory: string
    configuredControl?: boolean
    /** `AcpLaunchSpec.absoluteMcpCommands`: the child environment and session folder each stdio
     *  command is resolved from. */
    absoluteCommandsIn?: { env: Readonly<Record<string, string>>; cwd: string }
  }
): Promise<{
  mcpServers?: McpServer[]
  orcaMcpServerNames: string[]
  toolsKey?: string
  bindControlMcp?: AcpControlMcp
}> {
  const configuredControl =
    launchContext?.configuredControl || own.some((server) => server.name === ORCA_CONTROL_NAME)
  const offered = toolsOff
    ? []
    : tools.servers.filter((server) => !configuredControl || !isFirstPartyOrcaControlServer(server))
  const shape = (servers: McpServer[]) =>
    launchContext
      ? wrapAntigravityAcpMcpServers(launchContext.agent, servers, launchContext.dataDirectory, {
          botId: tools.botId
        })
      : Promise.resolve(servers)
  const rawOrca = offered.map(acpMcpServer)
  const orca = await shape(rawOrca)
  const orcaNames = new Set(rawOrca.map((bot) => bot.name))
  const ownKept = own.filter((one) => !orcaNames.has(one.name))
  const absolute = launchContext?.absoluteCommandsIn
  const deliveredOrca = absolute
    ? await withAbsoluteMcpCommands(orca, absolute.env, absolute.cwd)
    : orca
  const deliveredOwn = absolute
    ? await withAbsoluteMcpCommands(ownKept, absolute.env, absolute.cwd)
    : ownKept
  const mcpServers = [...deliveredOrca, ...deliveredOwn]
  const index = offered.findIndex(isFirstPartyOrcaControlServer)
  const control = offered[index]
  const placeholder = deliveredOrca.find((server) => server.name === orca[index]?.name)
  const bindControlMcp: AcpControlMcp | undefined =
    control && 'command' in control && placeholder
      ? async (sessionId, callerEnv, live) => {
          const others = mcpServers.filter((server) => server !== placeholder)
          const caller = await provisionOrcaControlCaller(
            control,
            { sessionId, botId: tools.botId },
            callerEnv,
            live
          )
          if (!caller) {
            return others
          }
          const shaped = await shape([acpMcpServer({ ...control, env: caller.env })])
          const [bound] = absolute
            ? await withAbsoluteMcpCommands(shaped, absolute.env, absolute.cwd)
            : shaped
          if (!bound || live.aborted) {
            caller.withdraw()
            return others
          }
          return mcpServers.map((server) => (server === placeholder ? bound : server))
        }
      : undefined
  // The names as stored, so a PATH change alone never reads as different tools.
  return {
    ...(mcpServers.length ? { mcpServers } : {}),
    ...(bindControlMcp ? { bindControlMcp } : {}),
    orcaMcpServerNames: deliveredOrca.map((server) => server.name),
    ...(ownRead ? { toolsKey: await mcpServerSetKey(orca) } : {})
  }
}

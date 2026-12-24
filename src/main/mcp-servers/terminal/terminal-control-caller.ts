import type { BotToolServer } from '../../../shared/bot-tools'
import { BOT_TOOLS_TOKEN_ENV } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import {
  isFirstPartyOrcaControlServer,
  orcaControlServer,
  orcaControlWslServer
} from '../orca-control-server'
import { botToolRelay } from '../../bots/tool-relay/bot-tool-relay'
import { provisionOrcaControlCaller } from '../orca-control-caller'
import { canOfferWslControl } from './terminal-mcp-wsl-servers'
import type { TerminalMcpLaunchInput } from './terminal-mcp-launch'

export async function bindTerminalControlMcp(
  offered: readonly BotToolServer[],
  agent: string,
  launch: Pick<
    TerminalMcpLaunchInput,
    'ownerTerminalHandle' | 'workerControlMcp' | 'env' | 'wsl' | 'codexHome' | 'signal'
  >,
  cwd: string | undefined
): Promise<{ servers: readonly BotToolServer[]; withdraw?: () => void }> {
  const control = offered.find(isFirstPartyOrcaControlServer)
  if (!control) {
    return { servers: offered }
  }
  const others = offered.filter((server) => server !== control)
  const { ownerTerminalHandle, workerControlMcp, env, wsl, codexHome, signal } = launch
  if (!ownerTerminalHandle || env[BOT_TOOLS_TOKEN_ENV] !== undefined || !('command' in control)) {
    return { servers: others }
  }
  if (
    wsl &&
    agent !== 'claude' &&
    !(await canOfferWslControl(agent, wsl.distro, cwd, {
      ...env,
      ...(codexHome ? { CODEX_HOME: codexHome } : {})
    }))
  ) {
    return { servers: others }
  }
  if (signal?.aborted) {
    return { servers: others }
  }
  const botId = workerControlMcp?.botId ?? null
  const bot = botId === null ? null : botToolRelay.terminalCaller(botId)
  if (botId !== null && !bot) {
    return { servers: others }
  }
  const server = bot
    ? await (wsl
        ? orcaControlWslServer(control.command, undefined, 'bot')
        : orcaControlServer(undefined, 'bot'))
    : control
  if (!server || !('command' in server) || signal?.aborted) {
    return { servers: others }
  }
  const lease = workerControlMcp?.claim()
  if (workerControlMcp && !lease) {
    return { servers: others }
  }
  const live = lease && bot ? AbortSignal.any([lease.signal, bot.live]) : lease?.signal
  const caller = await provisionOrcaControlCaller(
    server,
    { terminalHandle: ownerTerminalHandle, botId },
    bot ? { [BOT_TOOLS_TOKEN_ENV]: bot.token } : env,
    live
  )
  if (!caller || signal?.aborted || live?.aborted) {
    caller?.withdraw()
    lease?.release()
    return { servers: others }
  }
  return {
    servers: offered.map((one) => (one === control ? { ...server, env: caller.env } : one)),
    withdraw: () => {
      caller.withdraw()
      lease?.release()
    }
  }
}

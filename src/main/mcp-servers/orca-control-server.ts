import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { BotToolServer } from '../../shared/bot-tools'
import { LOOK_AROUND_MCP_NAME } from '../../shared/bots/bot-look-around-mcp'
import {
  BOT_TOOLS_TOKEN_ENV,
  ORCA_AGENT_SESSION_ID_ENV,
  ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV
} from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { ORCA_STRUCTURED_SESSION_ENV } from '../../shared/agent-launch/environment/structured-session-marker'
import { ORCAD_CLI_ENTRY_FILENAME } from '../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { isBunCompiledExecutable } from '../../shared/runtime/bun-compiled-executable'
import { thisAppOrcaCliLauncher } from '../cli/launchers/this-app-orca-cli-launcher'
import { issueOrcaControlToolCaller } from '../runtime/agent-session/environment/shared-tool-process-callers'
import { issueLookAroundCaller } from './look-around-caller-grants'

export const ORCA_CONTROL_NAME = 'orca-control'
const ORCA_CONTROL_SERVER_FILE = 'orca-control-server.js'

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}
const firstPartyServers = new WeakSet<BotToolServer>()
const lookAroundBots = new WeakMap<BotToolServer, { botId: string; live: () => boolean }>()

function firstParty(server: BotToolServer): BotToolServer {
  firstPartyServers.add(server)
  return server
}

export function isFirstPartyOrcaControlServer(server: BotToolServer): boolean {
  return firstPartyServers.has(server)
}

export function isLookAroundControlServer(server: BotToolServer): boolean {
  return lookAroundBots.has(server)
}

export function issueOrcaControlCallerGrant(
  server: BotToolServer,
  claim: { sessionId?: string; terminalHandle?: string; botId: string | null },
  callerEnv: Readonly<Record<string, string>>
): { token: string; revoke: () => void } | null {
  if (!isFirstPartyOrcaControlServer(server) || (!claim.sessionId && !claim.terminalHandle)) {
    return null
  }
  const serverEnv = 'command' in server ? (server.env ?? {}) : {}
  const look = lookAroundBots.get(server)
  if (look) {
    return claim.sessionId &&
      claim.botId === look.botId &&
      look.live() &&
      serverEnv[ORCA_AGENT_SESSION_ID_ENV] === claim.sessionId
      ? issueLookAroundCaller({ sessionId: claim.sessionId, botId: look.botId }, look.live)
      : null
  }
  if (serverEnv[ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV] !== (claim.botId === null ? 'owner' : 'bot')) {
    return null
  }
  if (claim.sessionId && serverEnv[ORCA_AGENT_SESSION_ID_ENV] !== claim.sessionId) {
    return null
  }
  if (
    claim.terminalHandle &&
    serverEnv.ORCA_TERMINAL_HANDLE &&
    serverEnv.ORCA_TERMINAL_HANDLE !== claim.terminalHandle
  ) {
    return null
  }
  const terminalHandle = claim.terminalHandle ?? serverEnv.ORCA_TERMINAL_HANDLE
  const botToken = callerEnv[BOT_TOOLS_TOKEN_ENV]
  if ((claim.botId !== null) !== Boolean(botToken)) {
    return null
  }
  return issueOrcaControlToolCaller({
    ...(claim.sessionId ? { [ORCA_AGENT_SESSION_ID_ENV]: claim.sessionId } : {}),
    ...(terminalHandle ? { ORCA_TERMINAL_HANDLE: terminalHandle } : {}),
    ...(botToken ? { [BOT_TOOLS_TOKEN_ENV]: botToken } : {})
  })
}

async function controlSessionEnv(
  sessionId: string | undefined,
  principal: 'owner' | 'bot' | 'look-around'
): Promise<Record<string, string>> {
  if (!sessionId) {
    return { [ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]: principal }
  }
  const { resolveStructuredWorkerIdentityForSession } =
    await import('../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority')
  const worker = resolveStructuredWorkerIdentityForSession(sessionId, null)
  return {
    [ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]: principal,
    [ORCA_STRUCTURED_SESSION_ENV]: '1',
    [ORCA_AGENT_SESSION_ID_ENV]: sessionId,
    ...(worker ? { ORCA_TERMINAL_HANDLE: worker.handle } : {})
  }
}

/** A Windows-host WSL agent reaches its profile through the managed CLI bridge. */
export async function orcaControlWslServer(
  launcher: string | null,
  sessionId?: string,
  principal: 'owner' | 'bot' = 'owner'
): Promise<BotToolServer | null> {
  if (!launcher || process.env.ORCA_CONTROL_MCP === '0') {
    return null
  }
  return firstParty({
    name: ORCA_CONTROL_NAME,
    command: launcher,
    args: ['mcp', 'control'],
    env: await controlSessionEnv(sessionId, principal)
  })
}

/** A private stdio connection per agent keeps the original session identity for every call. */
export async function orcaControlServer(
  sessionId?: string,
  principal: 'owner' | 'bot' = 'owner'
): Promise<BotToolServer | null> {
  return controlServer(sessionId, principal, ORCA_CONTROL_NAME)
}

export async function lookAroundControlServer(
  sessionId: string,
  botId: string,
  live: () => boolean
): Promise<BotToolServer | null> {
  const server = await controlServer(sessionId, 'look-around', LOOK_AROUND_MCP_NAME)
  if (server) {
    lookAroundBots.set(server, { botId, live })
  }
  return server
}

async function controlServer(
  sessionId: string | undefined,
  principal: 'owner' | 'bot' | 'look-around',
  name: string
): Promise<BotToolServer | null> {
  if (!hasAppEnvironment() || process.env.ORCA_CONTROL_MCP === '0') {
    return null
  }
  const app = getAppEnvironment()
  const userDataPath = app.getPath('userData')
  const launcher = thisAppOrcaCliLauncher(userDataPath)
  if (!launcher) {
    return null
  }
  // Node hosts can run the adjacent server bundle directly. Older installs may lack that bundle.
  const headless = Boolean(app.getCliLauncherPath?.()) && !isBunCompiledExecutable()
  const electronDev = !headless && !app.isPackaged() && launcher.endsWith('.cmd')
  const entry = headless || electronDev ? join(app.getAppPath(), ORCAD_CLI_ENTRY_FILENAME) : null
  // `out/mcp` holds the packaged server; a slot without it serves MCP from the CLI bundle.
  const packaged = headless ? join(app.getAppPath(), '..', 'mcp', ORCA_CONTROL_SERVER_FILE) : null
  const standalone = packaged && (await exists(packaged)) ? packaged : null
  if (!(await exists(entry ?? launcher))) {
    return null
  }
  const env: Record<string, string> = {
    ORCA_USER_DATA_PATH: userDataPath,
    ORCA_CLI_COMMAND: launcher,
    ORCA_ENVIRONMENT: '',
    ORCA_PAIRING_CODE: '',
    ORCA_REMOTE_PAIRING: '',
    ...(await controlSessionEnv(sessionId, principal))
  }
  if (electronDev) {
    env.ELECTRON_RUN_AS_NODE = '1'
  }
  if (entry) {
    env.NODE_OPTIONS = ''
    env.NODE_REPL_EXTERNAL_MODULE = ''
  }
  return firstParty({
    name,
    command: entry ? process.execPath : launcher,
    args: standalone ? [standalone] : entry ? [entry, 'mcp', 'control'] : ['mcp', 'control'],
    env
  })
}

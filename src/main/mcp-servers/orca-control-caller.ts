import { randomUUID } from 'node:crypto'
import { addAbortListener } from 'node:events'
import { isAbsolute, relative } from 'node:path'
import {
  BOT_TOOLS_TOKEN_ENV,
  MCP_TOKEN_ENV,
  ORCA_AGENT_SESSION_ID_ENV,
  ORCA_AGENT_SESSION_TOOL_TOKEN_ENV,
  REMOTE_RUNTIME_SELECTOR_ENV_KEYS,
  readInjectedBotToken
} from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import {
  ORCA_CONTROL_CALLER_FILE_ENV,
  ORCA_CONTROL_CALLER_TOKEN_PATTERN,
  orcaControlCallerFilePath
} from '../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { BotToolServer } from '../../shared/bot-tools'
import { removeFileWithWindowsRetryAsync } from '../../shared/file-write/windows-retry-file-operations'
import { writeNewOwnerOnlyFile } from '../../shared/secure-storage/secure-file-exclusive-write'
import { botToolRelay } from '../bots/tool-relay/bot-tool-relay'
import { isLookAroundControlServer, issueOrcaControlCallerGrant } from './orca-control-server'

type CallerClaim = Parameters<typeof issueOrcaControlCallerGrant>[1]
export type CallerCarrier = { env: Record<string, string>; withdraw: () => void }

const current = new Map<string, () => void>()

/** Give one approved launch a fresh locator and keep its grant only while that launch is live. */
export async function provisionOrcaControlCaller(
  server: BotToolServer,
  claim: CallerClaim,
  callerEnv: Readonly<Record<string, string>>,
  live?: AbortSignal
): Promise<CallerCarrier | null> {
  const base = 'command' in server ? server.env : undefined
  if (!base || live?.aborted || base[ORCA_AGENT_SESSION_ID_ENV] !== claim.sessionId) {
    return null
  }
  const sessionId = claim.sessionId
  const terminalHandle = claim.terminalHandle ?? base.ORCA_TERMINAL_HANDLE
  if (
    (sessionId !== undefined && (!sessionId || sessionId.trim() !== sessionId)) ||
    (terminalHandle !== undefined && (!terminalHandle || terminalHandle.trim() !== terminalHandle))
  ) {
    return null
  }
  const botToken = readInjectedBotToken(callerEnv)
  if (
    !isLookAroundControlServer(server) &&
    (claim.botId === null ? botToken : !botToken || botToolRelay.botOf(botToken) !== claim.botId)
  ) {
    return null
  }
  const declaredProfile = base.ORCA_USER_DATA_PATH
  const profile = hasAppEnvironment()
    ? getAppEnvironment().getPath('userData')
    : (declaredProfile ?? '')
  const name = randomUUID()
  const path = orcaControlCallerFilePath(profile, name)
  if (
    !path ||
    (declaredProfile !== undefined &&
      declaredProfile !== profile &&
      (!isAbsolute(declaredProfile) || relative(declaredProfile, profile) !== ''))
  ) {
    return null
  }
  const grant = issueOrcaControlCallerGrant(server, claim, callerEnv)
  if (!grant) {
    return null
  }
  if (!ORCA_CONTROL_CALLER_TOKEN_PATTERN.test(grant.token)) {
    grant.revoke()
    return null
  }

  // A relaunch may switch principals while keeping its Orca session or terminal.
  const keys = [
    ...(sessionId ? [`session:${sessionId}`] : []),
    ...(terminalHandle ? [`terminal:${terminalHandle}`] : [])
  ]
  for (const key of keys) {
    current.get(key)?.()
  }

  let abortListener: ReturnType<typeof addAbortListener> | undefined
  let published = false
  let withdrawn = false
  const remove = () => removeFileWithWindowsRetryAsync(path).catch(() => {})
  const withdraw = (): void => {
    if (withdrawn) {
      return
    }
    withdrawn = true
    grant.revoke()
    abortListener?.[Symbol.dispose]()
    for (const key of keys) {
      if (current.get(key) === withdraw) {
        current.delete(key)
      }
    }
    // While writing, the publisher owns cleanup and closes its handle first.
    if (published) {
      void remove()
    }
  }
  for (const key of keys) {
    current.set(key, withdraw)
  }
  if (live) {
    abortListener = addAbortListener(live, withdraw)
  }

  const env: Record<string, string> = {
    ...base,
    ORCA_USER_DATA_PATH: profile,
    [ORCA_AGENT_SESSION_ID_ENV]: sessionId ?? '',
    ORCA_TERMINAL_HANDLE: terminalHandle ?? '',
    [ORCA_CONTROL_CALLER_FILE_ENV]: name
  }
  delete env[BOT_TOOLS_TOKEN_ENV]
  delete env[MCP_TOKEN_ENV]
  delete env[ORCA_AGENT_SESSION_TOOL_TOKEN_ENV]
  for (const key of REMOTE_RUNTIME_SELECTOR_ENV_KEYS) {
    env[key] = ''
  }
  try {
    published = await writeNewOwnerOnlyFile(path, grant.token, () => !withdrawn)
  } catch {
    withdraw()
    return null
  }
  if (withdrawn && published) {
    await remove()
    return null
  }
  if (!published) {
    withdraw()
    return null
  }
  return { env, withdraw }
}

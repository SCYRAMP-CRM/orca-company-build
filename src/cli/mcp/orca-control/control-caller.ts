import {
  readInjectedAgentSessionId,
  readInjectedBotToken
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'

export type ControlPrincipal = 'owner' | 'bot'

export function readControlCaller(principal: ControlPrincipal) {
  return {
    principal,
    sessionId: readInjectedAgentSessionId(),
    botToken: readInjectedBotToken(),
    terminal: process.env.ORCA_TERMINAL_HANDLE,
    paneKey: process.env.ORCA_PANE_KEY
  }
}

export type ControlCaller = ReturnType<typeof readControlCaller>

export function requireControlBotToken(caller: ControlCaller): string {
  if (caller.principal !== 'bot' || !caller.botToken) {
    throw new RuntimeClientError(
      'permission_denied',
      'The calling bot’s Orca credential is unavailable.'
    )
  }
  return caller.botToken
}

export function localChat(caller: ControlCaller, client: Pick<RuntimeClient, 'isRemote'>) {
  if (caller.principal === 'bot') {
    requireControlBotToken(caller)
    if (client.isRemote || !caller.sessionId) {
      throw new RuntimeClientError('permission_denied', 'Use the Orca host running this bot chat.')
    }
  } else {
    requireUserCaller(caller)
  }
  return { callerSessionId: client.isRemote ? undefined : caller.sessionId }
}

export function requireLocalChat(
  caller: ControlCaller,
  client: Pick<RuntimeClient, 'isRemote'>
): string {
  const { callerSessionId } = localChat(caller, client)
  if (!callerSessionId) {
    throw new RuntimeClientError('permission_denied', 'Run this tool from the acting Orca chat.')
  }
  return callerSessionId
}

export function requireUserCaller(caller: ControlCaller): void {
  if (caller.principal !== 'owner' || caller.botToken) {
    throw new RuntimeClientError('permission_denied', 'This tool requires an Orca user session.')
  }
}

export function requireOrchestrationCaller(
  caller: ControlCaller,
  client: Pick<RuntimeClient, 'isRemote'>
): string | undefined {
  if (client.isRemote) {
    throw new RuntimeClientError(
      'permission_denied',
      'Use the Orca host running the calling session to route orchestration mail or workers.'
    )
  }
  localChat(caller, client)
  const from = caller.terminal
  if (!caller.sessionId && !from) {
    throw new RuntimeClientError(
      'permission_denied',
      'Run this tool from an Orca chat or terminal with an orchestration identity.'
    )
  }
  return caller.sessionId ? undefined : from
}

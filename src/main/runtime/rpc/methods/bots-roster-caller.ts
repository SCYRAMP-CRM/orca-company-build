import type { Bot } from '../../../../shared/bot-types'
import { botOfToken, BOT_TOKEN_ENDED } from '../../../bots/bot-of-caller'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { botOfAuthenticatedLocalSession } from '../../../bots/bot-worker-principal'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { InvalidArgumentError, type RpcContext } from '../core'

export function botRosterCaller(
  params: { callerSessionId?: string; botToken?: string },
  context: RpcContext
): { sessionId: string | undefined; bot: Bot | null } {
  const sessionId = context.pairedDeviceId === undefined ? params.callerSessionId : undefined
  if (params.botToken === undefined) {
    return { sessionId, bot: sessionId ? botOfSession(context.runtime.bots, sessionId) : null }
  }
  const proven = sessionCallerOf(context.orchestrationCaller)?.sessionId
  if (context.caller?.kind !== 'local-cli' || !proven || proven !== sessionId) {
    throw new InvalidArgumentError('A bot can list itself only from its local Orca session.')
  }
  const credential = botOfToken(context.runtime, params.botToken, context.pairedDeviceId)
  if (credential.kind !== 'bot') {
    throw new InvalidArgumentError(BOT_TOKEN_ENDED)
  }
  if (botOfAuthenticatedLocalSession(context.runtime, proven) !== credential.bot.id) {
    throw new InvalidArgumentError('This bot grant does not belong to the calling session.')
  }
  return { sessionId, bot: credential.bot }
}

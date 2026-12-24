import type { Bot } from '../../../../shared/bot-types'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { botOfToken, BOT_TOKEN_ENDED } from '../../../bots/bot-of-caller'
import { botOfAuthenticatedLocalSession } from '../../../bots/bot-worker-principal'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { InvalidArgumentError, type RpcContext } from '../core'

/** The bot `botId` names, else the calling chat's; a session id names a chat only on its own host,
 *  so a paired client's claim names none. */
export function namedOrCallerBot(
  params: { botId?: string; callerSessionId?: string; botToken?: string },
  context: RpcContext
): { bot: Bot; caller: string | undefined; callerBot: Bot | null } {
  const { runtime } = context
  runtime.bots.assertEnabled()
  const caller = context.pairedDeviceId === undefined ? params.callerSessionId : undefined
  let callerBot = caller ? botOfSession(runtime.bots, caller) : null
  if (params.botToken !== undefined) {
    const session = sessionCallerOf(context.orchestrationCaller)?.sessionId
    if (context.caller?.kind !== 'local-cli' || !session || session !== caller) {
      throw new InvalidArgumentError('A bot can act only from its authenticated local session.')
    }
    const credential = botOfToken(runtime, params.botToken, context.pairedDeviceId)
    if (credential.kind !== 'bot') {
      throw new InvalidArgumentError(BOT_TOKEN_ENDED)
    }
    if (botOfAuthenticatedLocalSession(runtime, session) !== credential.bot.id) {
      throw new InvalidArgumentError('This bot grant does not belong to the calling session.')
    }
    callerBot = credential.bot
  }
  if (params.botToken !== undefined && callerBot && params.botId && params.botId !== callerBot.id) {
    throw new InvalidArgumentError('A bot can act only on itself.')
  }
  const bot = params.botId
    ? runtime.bots.list().find((entry) => entry.id === params.botId)
    : callerBot
  if (!bot) {
    throw new InvalidArgumentError(
      params.botId ? 'bot_not_found' : 'Name the bot with --bot, or run this from the bot’s chat.'
    )
  }
  return { bot, caller, callerBot }
}

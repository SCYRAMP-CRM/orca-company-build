import { botOfSession } from '../../../bots/bot-session-tabs'
import { InvalidArgumentError, type RpcContext } from '../core'
import { namedOrCallerBot } from './bots-caller-bot'

export function requireBotConnectorCaller(
  params: { callerSessionId: string; botToken?: string | undefined },
  context: RpcContext
) {
  const { callerSessionId, botToken } = params
  if (botToken !== undefined) {
    return namedOrCallerBot({ callerSessionId, botToken }, context).bot
  }
  const { runtime, pairedDeviceId } = context
  runtime.bots.assertEnabled()
  const bot = pairedDeviceId === undefined ? botOfSession(runtime.bots, callerSessionId) : null
  if (!bot) {
    throw new InvalidArgumentError("Run this from a bot's chat.")
  }
  return bot
}

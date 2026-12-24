import { LOOK_AROUND_REFUSAL } from '../../../bots/bot-look-around-policy'
import { botOfCaller } from '../../../bots/bot-of-caller'
import { InvalidArgumentError, type RpcContext } from '../core'
import { namedOrCallerBot } from './bots-caller-bot'

/** The bot a setup card is for: the chat the command ran from, or the bot named. */
export function setupBot(
  params: { callerSessionId?: string; botId?: string; botToken?: string },
  context: RpcContext
) {
  const { runtime } = context
  runtime.bots.assertEnabled()
  const bot = params.botToken
    ? namedOrCallerBot(params, context).bot
    : botOfCaller(runtime, params.callerSessionId, context.pairedDeviceId)
  if (bot) {
    if (params.callerSessionId && runtime.lookAround.botOfLook(params.callerSessionId)) {
      throw new InvalidArgumentError(LOOK_AROUND_REFUSAL)
    }
    return bot
  }
  if (!params.botId) {
    throw new InvalidArgumentError("Run this from a bot's chat, or name the bot.")
  }
  return namedOrCallerBot({ botId: params.botId }, context).bot
}

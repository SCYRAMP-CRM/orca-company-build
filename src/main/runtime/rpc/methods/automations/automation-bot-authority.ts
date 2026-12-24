import { botOfCaller, botOfToken, BOT_TOKEN_ENDED } from '../../../../bots/bot-of-caller'
import { LOOK_AROUND_REFUSAL } from '../../../../bots/bot-look-around-policy'
import { sessionCallerOf } from '../../../orchestration/addressing/orchestration-caller-identity'
import { InvalidArgumentError, type RpcContext } from '../../core'

export function automationBotAuthority(token: string | undefined, context: RpcContext) {
  if (token === undefined) {
    return undefined
  }
  const { runtime } = context
  const sessionId = sessionCallerOf(context.orchestrationCaller)?.sessionId
  if (context.caller?.kind !== 'local-cli' || !sessionId) {
    throw new InvalidArgumentError(
      'A bot automation requires its authenticated local Orca session.'
    )
  }
  const callerSessionId: string = sessionId
  const assertActive = () => {
    const credential = botOfToken(runtime, token, context.pairedDeviceId)
    if (credential.kind !== 'bot') {
      throw new InvalidArgumentError(BOT_TOKEN_ENDED)
    }
    if (botOfCaller(runtime, callerSessionId, context.pairedDeviceId)?.id !== credential.bot.id) {
      throw new InvalidArgumentError('This bot token does not belong to the calling session.')
    }
    return credential.bot.id
  }
  const botId = assertActive()

  function assertTarget(ownerBotId: string | undefined | (() => string | undefined)) {
    const actingBot = assertActive()
    if (actingBot !== (typeof ownerBotId === 'function' ? ownerBotId() : ownerBotId)) {
      throw new InvalidArgumentError('This automation is outside the calling bot’s scope.')
    }
  }

  function assertWrite(ownerBotId: string | undefined | (() => string | undefined)) {
    assertTarget(ownerBotId)
    if (runtime.lookAround.botOfLook(callerSessionId)) {
      throw new InvalidArgumentError(LOOK_AROUND_REFUSAL)
    }
  }

  return {
    botId,
    sessionId: callerSessionId,
    assertTarget,
    assertWrite,
    beforeWrite: (id: string) => () => assertWrite(() => runtime.showAutomation(id).bot?.botId)
  }
}

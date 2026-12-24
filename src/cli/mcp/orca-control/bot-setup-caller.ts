import type { RuntimeClient } from '../../runtime/client'
import { readControlCaller, requireControlBotToken, requireLocalChat } from './control-caller'

export function botSetupCaller(client: RuntimeClient) {
  const caller = readControlCaller('bot')
  return {
    callerSessionId: requireLocalChat(caller, client),
    botToken: requireControlBotToken(caller)
  }
}

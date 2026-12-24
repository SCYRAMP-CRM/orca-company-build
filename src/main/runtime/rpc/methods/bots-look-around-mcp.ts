import { LookAroundMcpCall } from '../../../../shared/rpc-contract/bots-look-around-params'
import { canSuggestInLook } from '../../../bots/bot-look-around-state'
import { lookAroundCaller } from '../../../mcp-servers/look-around-caller-grants'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { assertItemsOfBot } from './bots-items-owner-person'
import { showBotItemPage } from './bots-items-show'
import { resolveItem } from './bots-items-write-support'
import { submitLookAroundSuggestion } from './look-around-suggestion'

function requireLookAround(
  { runtime, caller, pairedDeviceId }: RpcContext,
  token: string,
  sessionId: string
) {
  const grant =
    caller?.kind === 'local-cli' && pairedDeviceId === undefined
      ? lookAroundCaller(token, sessionId)
      : undefined
  if (
    !grant ||
    !runtime.bots.enabled() ||
    !runtime.bots.list().some((bot) => bot.id === grant.botId) ||
    !canSuggestInLook(runtime.lookAround.get(grant.botId), grant.sessionId)
  ) {
    throw new InvalidArgumentError('Look around requires a live run grant.')
  }
  return grant
}

export const BOT_LOOK_AROUND_MCP_METHOD = defineMethod({
  name: 'bots.lookAround.tool',
  permission: 'workspace',
  share: 'not-shared',
  params: LookAroundMcpCall,
  handler: async (params, context) => {
    const { runtime } = context
    const { botId, sessionId } = requireLookAround(context, params.token, params.sessionId)
    switch (params.operation) {
      case 'check':
        return { authorized: true }
      case 'suggest_bot_action':
        return submitLookAroundSuggestion(runtime.lookAround, botId, sessionId, params.input)
      case 'show_item': {
        const store = runtime.botItems.store()
        const record = await resolveItem(store, params.input.item)
        assertItemsOfBot(botId, [record])
        const page = await showBotItemPage(record, params.input, context)
        assertItemsOfBot(botId, [await resolveItem(store, record.uid)])
        requireLookAround(context, params.token, sessionId)
        return page
      }
    }
  }
})

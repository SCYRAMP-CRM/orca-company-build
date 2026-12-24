// Bringing a bot over from another app: the bots other apps keep on this host, and the plan and summary
// cards the new bot puts in its chat (`orca bot import plan|done`).
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { botImportDoneBody, botImportPlanBody } from '../../../../shared/bots/bot-import-cards'
import type { AgentJournalPlainStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  BotImportDoneCard,
  BotImportPlanCard,
  BotImportSources
} from '../../../../shared/rpc-contract/bots-import-params'
import { findBotImportSources } from '../../../bots/bot-import-sources'
import { createChatOrcaSessionIdResolver } from '../../orchestration/addressing/session-lineage/canonical-orca-session-id'
import { botHomeOfSession } from '../../../../shared/bots/bot-home-of'
import { namedOrCallerBot } from './bots-caller-bot'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { LOOK_AROUND_REFUSAL } from '../../../bots/bot-look-around-policy'
import { refuseBotGroupRoomCard } from '../../../bots/bot-group-session-access'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'

function callingBot(
  runtime: OrcaRuntimeService,
  callerSessionId: string,
  pairedDeviceId: string | undefined
) {
  runtime.bots.assertEnabled()
  // A session id names a chat only on its own host.
  const bot = pairedDeviceId === undefined ? botOfSession(runtime.bots, callerSessionId) : null
  if (!bot) {
    throw new InvalidArgumentError("Run this from a bot's chat.")
  }
  if (runtime.lookAround.botOfLook(callerSessionId)) {
    throw new InvalidArgumentError(LOOK_AROUND_REFUSAL)
  }
  return bot
}

function importingHome(
  params: { callerSessionId?: string; botToken?: string },
  context: RpcContext
) {
  if (!params.botToken || !params.callerSessionId) {
    throw new InvalidArgumentError('This import requires an authenticated bot Home chat.')
  }
  const { bot } = namedOrCallerBot(params, context)
  if (
    !bot.importedFrom ||
    botHomeOfSession(bot, params.callerSessionId, createChatOrcaSessionIdResolver()) !== 'owner' ||
    context.runtime.lookAround.botOfLook(params.callerSessionId)
  ) {
    throw new InvalidArgumentError(
      'This import requires the owner-selected source in the bot Home chat.'
    )
  }
  refuseBotGroupRoomCard(params.callerSessionId)
  return { bot, importer: bot.importedFrom }
}

async function writeCard(sessionId: string, body: AgentJournalPlainStatusItem, kind: string) {
  refuseBotGroupRoomCard(sessionId)
  const host = getStructuredAgentSessionHost()
  // Null for a session this host doesn't run.
  const destination = await host?.captureAgentStartDestination(sessionId)
  if (!host || !destination) {
    throw new InvalidArgumentError('Run this from your chat in Orca.')
  }
  await host.appendAgentStart(
    destination,
    { body, messageId: `${kind}:${randomUUID()}` },
    Date.now()
  )
}

export const BOT_IMPORT_METHODS = [
  defineMethod({
    name: 'bots.import.sources',
    permission: 'workspace',
    share: 'not-shared',
    params: BotImportSources,
    handler: async (params, context) => {
      if (params.scope || params.botToken) {
        return { importer: importingHome(params, context).importer }
      }
      const { runtime } = context
      runtime.bots.assertEnabled()
      return {
        sources: await findBotImportSources(
          { home: homedir(), platform: process.platform, env: process.env },
          runtime.bots.list()
        )
      }
    }
  }),
  defineMethod({
    name: 'bots.import.plan',
    permission: 'workspace',
    share: 'not-shared',
    params: BotImportPlanCard,
    handler: async ({ callerSessionId, plan, ...params }, context) => {
      const bot =
        params.scope || params.botToken
          ? importingHome({ ...params, callerSessionId }, context).bot
          : callingBot(context.runtime, callerSessionId, context.pairedDeviceId)
      await writeCard(
        callerSessionId,
        botImportPlanBody({ ...plan, botId: bot.id }),
        'bot-import-plan'
      )
      return {
        message:
          'Your owner now sees the plan as a card in this chat, with a checkbox on each item that comes over. End your turn and wait for their answer; write nothing until then.'
      }
    }
  }),
  defineMethod({
    name: 'bots.import.done',
    permission: 'workspace',
    share: 'not-shared',
    params: BotImportDoneCard,
    handler: async ({ callerSessionId, done, ...params }, context) => {
      const bot =
        params.scope || params.botToken
          ? importingHome({ ...params, callerSessionId }, context).bot
          : callingBot(context.runtime, callerSessionId, context.pairedDeviceId)
      await writeCard(
        callerSessionId,
        botImportDoneBody({ ...done, botId: bot.id }),
        'bot-import-done'
      )
      return {
        message:
          'Your owner now sees the summary card. Next, offer what needs connecting, one card each, and say in one line to turn the schedules on once the old bot is off.'
      }
    }
  })
] as const

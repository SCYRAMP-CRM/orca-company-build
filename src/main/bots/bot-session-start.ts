import { opensHostTab } from '../../shared/bots/bot-acts-for'
import { actsForTabPerson } from './team-share/teammate-rules'
import { randomUUID } from 'node:crypto'
import {
  AGENT_CHAT_PERMISSION_MODE_OPTION_ID,
  newChatPermissionMode
} from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { createStructuredAgentSessionForWorktree } from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { createBackgroundStructuredAgentSession } from '../runtime/rpc/methods/structured-agent-session-create-background'
import { botStartOptions } from './bot-start-options'
import { BotSessionRefusedError } from './bot-session-refused-error'
import { supportedStructuredSeedOptions } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import type { Bot } from '../../shared/bot-types'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { BOT_HOME_NAME, botHomeActsFor } from '../../shared/bots/bot-home-of'
import { botStructuredHost, requireStructuredHost } from './bot-structured-host'
import { botMessageBody } from './bot-chat-delivery'
import { botWorkspaceSelector } from './bot-chat-replacement'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { BotConversationActsFor } from '../runtime/orchestration/db/bot-requests/bot-conversation-acts-for-store'
import type { InProcessCreateOptions } from '../native-chat/agent-session-wire/acquisition/structured-agent-session-create-options'
import type { BotRunFields } from './bot-run-message-body'

export type BotSessionStart = {
  sessionId?: string
  message?: { text: string; clientMessageId: string; run?: BotRunFields }
  /** The workspace selector the chat is made in, when it is not the bot's Home (an Agents Floor chat has its own). */
  workspaceSelector?: string
  /** Background work that cancels instead of installing the host once it is shutting down. */
  refuseDuringShutdown?: true
} & (
  | {
      background: true
      /** Whom the conversation acts for, recorded before it starts; unrecorded, its first message says. */
      actsFor?: BotConversationActsFor
    }
  // A chat with a tab names whom it acts for before it starts, which names whose tab it is.
  | { background?: undefined; actsFor: BotConversationActsFor }
) &
  InProcessCreateOptions

/** A new native chat in the bot's home, through native chat's own create, on the bot's agent (and its
 *  model, options and permission override, if any); the launch adds the preamble. With `message`, that message starts it,
 *  under the caller's id so its turn can be found. A `background` one (a thread's or a run's) gets no
 *  tab; it waits in the bot's Activity. Nor does one a teammate started (`opensHostTab`). */
export function startBotSession(
  runtime: OrcaRuntimeService,
  bot: Bot,
  input: BotSessionStart
): Promise<string> {
  return createBotSession(runtime, bot, input, false)
}

async function createBotSession(
  runtime: OrcaRuntimeService,
  bot: Bot,
  input: BotSessionStart,
  deferHomeTab: boolean
): Promise<string> {
  const sessionId = input.sessionId ?? randomUUID()
  if (input.actsFor) {
    runtime.getOrchestrationDb().recordBotConversationActsFor(sessionId, input.actsFor)
  }
  const permissionMode = bot.permissionMode && newChatPermissionMode(bot.agent, bot.permissionMode)
  // A model the agent no longer lists still goes through: the agent's own failure names it, as for any chat.
  const settings = () => runtime.requireStore().getSettings()
  const saved = botStartOptions(settings, bot, input.background === true)
  const launch = supportedStructuredSeedOptions(bot.agent, saved)
  const dropped = Object.keys(saved).filter((key) => !(key in launch))
  if (dropped.length) {
    console.warn(
      `[bots] ${bot.agent} no longer offers ${dropped.join(', ')}; starting without them`
    )
  }
  const options = {
    ...launch,
    ...(permissionMode ? { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permissionMode } : {})
  }
  const host = botStructuredHost(runtime, input.refuseDuringShutdown)
  // A chat the owner made in a teammate's workspace is listed there, as theirs are: no host tab.
  const create =
    input.background ||
    input.actsFor?.listHolder !== undefined ||
    !opensHostTab(input.actsFor?.actsFor)
      ? createBackgroundStructuredAgentSession
      : createStructuredAgentSessionForWorktree
  const created = await create({
    runtime,
    ensureHost: host,
    caller: { callerKey: `bot:${bot.id}` },
    envelope: {
      sessionId,
      clientOperationId: mintAgentSessionOperationId(Date.now()),
      expectedRuntimeFence: null,
      payloadFingerprint: ''
    },
    worktree: input.workspaceSelector ?? botWorkspaceSelector(bot),
    agent: bot.agent,
    // Whom it acts for names its tab's person; background work has none.
    person:
      deferHomeTab || input.background ? 'no-one' : actsForTabPerson(bot, input.actsFor.actsFor),
    // A picked model replaces the default selection, so a default effort for another model never rides along.
    // Background work always replaces it: the chat defaults hold the owner's last pick in any chat.
    ...(launch.model || input.background
      ? { optionsMode: 'replace-model-selection' as const }
      : {}),
    ...(Object.keys(options).length || input.background ? { options } : {}),
    ...(input.message
      ? {
          firstMessage: {
            clientMessageId: input.message.clientMessageId,
            body: botMessageBody(input.message.text, input.message.run)
          }
        }
      : {}),
    userConversationName: input.userConversationName,
    beforeFirstMessage: input.beforeFirstMessage,
    beforeDelivery: input.beforeDelivery,
    atRest: true,
    activate: false
  })
  // An at-rest chat whose tab was unconfirmed still exists, and showing it publishes the tab again;
  // a first message would stay undelivered, so that start fails.
  if (!created.ok && (input.message || !(await host()).deps.store.getConversation(sessionId))) {
    throw new BotSessionRefusedError(bot.agent, created.refusal)
  }
  return sessionId
}

export async function createFirstOwnerHome(runtime: OrcaRuntimeService, bot: Bot): Promise<string> {
  runtime.bots.assertEnabled()
  const sessionId = await runtime.bots.reserveOwnerHome(bot)
  const { store } = (await requireStructuredHost(runtime)).deps
  if (store.isSessionUnreadable(sessionId)) {
    throw new Error('bot_home_unavailable')
  }
  if (!store.getConversation(sessionId)) {
    // A tab at founding would collide with an ordinary chat already in the bot's workspace.
    await createBotSession(
      runtime,
      bot,
      {
        sessionId,
        actsFor: { actsFor: botHomeActsFor(bot, 'owner') },
        userConversationName: BOT_HOME_NAME
      },
      true
    )
  }
  const record = store.getConversation(sessionId)
  if (
    !record ||
    record.sessionId !== sessionId ||
    record.provider !== bot.agent ||
    record.location.workspaceId !== folderWorkspaceKey(bot.folderWorkspaceId) ||
    !store.isSessionInBackground(sessionId) ||
    runtime.chatTabPersonOf(sessionId) !== 'owner'
  ) {
    throw new Error('bot_home_unavailable')
  }
  runtime.bots.assertEnabled()
  await runtime.bots.setHome(bot.id, 'owner', {
    sessionId,
    agent: bot.agent,
    firstInFolder: bot.folderWorkspaceId
  })
  return sessionId
}

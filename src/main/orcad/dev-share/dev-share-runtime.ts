import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { botAccountShare } from '../../../shared/bots/bot-team-shares'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import {
  structuredAgentSessionMessageSendMutation,
  structuredAgentSessionSendBody
} from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { remoteRuntimeClientCapabilities } from '../../../shared/remote-runtime/remote-runtime-client-capabilities'
import { botShareChatIsTheirs, botShareReachesSession } from '../../bots/team-share/bot-share-chats'
import { botSharedWithAccount } from '../../bots/team-share/bot-share-access'
import { teamSharingOn } from '../../bots/team-share/team-sharing-switch'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { BOT_CHATS_METHODS, botChatTakingMailNow } from '../../runtime/rpc/methods/bots-chats'
import { STRUCTURED_AGENT_SESSION_METHODS } from '../../runtime/rpc/methods/structured-sessions/structured-agent-session'
import type { BotShareCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'

export type Share = { botId: string; accountId: string; shareId: string }
export type ShareCall =
  | { kind: 'list' }
  | { kind: 'open'; chatId: string }
  | { kind: 'send'; chatId: string; text: string; messageId: string }

function check(condition: unknown): asserts condition {
  if (!condition) {
    throw new Error('Dev share unavailable')
  }
}

const methods = [...BOT_CHATS_METHODS, ...STRUCTURED_AGENT_SESSION_METHODS].filter((m) =>
  ['bots.chats', 'agentSession.history', 'agentSession.send'].includes(m.name)
)
const rows = z.lazy(() =>
  z.object({
    chats: z.array(z.object({ id: z.string(), title: z.string().nullable(), closed: z.boolean() }))
  })
)
const snapshot = z.lazy(() =>
  z.object({
    page: z.object({
      sessionId: z.string(),
      items: z.array(z.object({ itemId: z.string(), body: z.unknown() }))
    })
  })
)
const visibleMessage = z.lazy(() =>
  z.object({
    kind: z.literal('message'),
    role: z.enum(['user', 'assistant']),
    blocks: z.array(z.unknown())
  })
)
const textBlock = z.lazy(() => z.object({ type: z.literal('text'), text: z.string() }))
const turn = z.lazy(() => z.object({ kind: z.literal('turn'), state: z.string() }))

/** Dedicated Dev process only. Every invocation uses the restricted share dispatcher. */
export function createDevShareRuntime(runtime: OrcaRuntimeService) {
  function accepted(target: Share) {
    check(teamSharingOn())
    runtime.bots.assertEnabled()
    const bots = runtime.bots.list()
    const bot = bots.find((entry) => entry.id === target.botId)
    check(bot && bot.hostId === 'local' && !bot.paused && botSharedWithAccount(bots, target))
    const share = botAccountShare(bot.shares, target.shareId, target.accountId)
    check(share && share.acceptedAt !== undefined)
    return bot
  }
  function catalog() {
    if (!teamSharingOn()) {
      return []
    }
    return runtime.bots.list().flatMap((bot) =>
      (bot.shares ?? []).flatMap((share) => {
        if (
          share.kind !== 'account' ||
          !share.acceptedAt ||
          bot.hostId !== 'local' ||
          bot.paused ||
          !botAccountShare(bot.shares, share.shareId, share.accountId)
        ) {
          return []
        }
        return [
          { botId: bot.id, accountId: share.accountId, shareId: share.shareId, name: bot.name }
        ]
      })
    )
  }

  function owns(target: Share, chatId: string) {
    const bot = accepted(target)
    const scope: BotShareCallerScope = {
      kind: 'bot-share',
      botId: target.botId,
      accountId: target.accountId
    }
    const chat = botChatTakingMailNow(runtime, bot, chatId)
    if (
      !chat ||
      !botShareChatIsTheirs(runtime, scope)(chatId) ||
      !botShareReachesSession(runtime, scope, chat.sessionId)
    ) {
      return false
    }
    const host = getStructuredAgentSessionHost()
    return host?.deps.toolFreeSession?.(chat.sessionId) === true
  }
  async function run(target: Share, call: ShareCall, current: () => boolean) {
    const scope: BotShareCallerScope = {
      kind: 'bot-share',
      botId: target.botId,
      accountId: target.accountId
    }
    const dispatcher = new RpcDispatcher({ runtime, methods, callerScope: scope })
    function allowed() {
      check(current())
      return accepted(target)
    }
    const dispatch = async (method: string, params: unknown, validate: () => void) => {
      validate()
      const response = await dispatcher.dispatch(
        { id: randomUUID(), authToken: '', method, params },
        {
          beforeInvoke: validate,
          clientKind: 'runtime',
          clientId: `crm-dev:${target.shareId}`,
          clientCapabilities: remoteRuntimeClientCapabilities(
            ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
          )
        }
      )
      validate()
      check(response.ok)
      return response.result
    }
    allowed()
    await runtime.ensureStructuredAgentSessionHost()
    const bot = allowed()
    const own = botShareChatIsTheirs(runtime, scope)
    function permitted(chatId: string) {
      const live = allowed()
      if (live.folderWorkspaceId !== bot.folderWorkspaceId || !own(chatId)) {
        return null
      }
      const chat = botChatTakingMailNow(runtime, live, chatId)
      if (!chat || !botShareReachesSession(runtime, scope, chat.sessionId)) {
        return null
      }
      const host = getStructuredAgentSessionHost()
      const record = host?.deps.store.getConversation(chat.sessionId)
      if (
        !record ||
        record.location.workspaceId !== folderWorkspaceKey(bot.folderWorkspaceId) ||
        !host?.deps.toolFreeSession?.(chat.sessionId)
      ) {
        return null
      }
      return { sessionId: chat.sessionId, fence: record.currentFence }
    }
    if (call.kind === 'list') {
      const result = rows.parse(await dispatch('bots.chats', { botId: target.botId }, allowed))
      return {
        chats: result.chats.flatMap((row) =>
          !row.closed && permitted(row.id)
            ? [{ id: row.id, title: row.title?.slice(0, 160) ?? null }]
            : []
        )
      }
    }
    const chat = permitted(call.chatId)
    check(chat)
    const verify = () => {
      const live = permitted(call.chatId)
      check(
        live &&
          live.sessionId === chat.sessionId &&
          (call.kind !== 'send' || live.fence === chat.fence)
      )
    }
    if (call.kind === 'send') {
      check(
        call.text.trim().length > 0 &&
          call.text.length <= 4000 &&
          !call.text.trimStart().startsWith('/')
      )
      const result = await dispatch(
        'agentSession.send',
        structuredAgentSessionMessageSendMutation({
          sessionId: chat.sessionId,
          clientOperationId: call.messageId,
          expectedRuntimeFence: chat.fence,
          body: structuredAgentSessionSendBody(call.text, [])
        }),
        verify
      )
      check(z.object({ ok: z.literal(true) }).safeParse(result).success)
      return { accepted: true }
    }
    check(call.kind === 'open')
    const { page } = snapshot.parse(
      await dispatch(
        'agentSession.history',
        {
          sessionId: chat.sessionId,
          direction: 'tail',
          limit: 75
        },
        verify
      )
    )
    check(page.sessionId === chat.sessionId)
    let busy = false
    const messages = page.items.flatMap(({ itemId, body }) => {
      const status = turn.safeParse(body)
      if (status.success) {
        busy = status.data.state === 'running'
      }
      const message = visibleMessage.safeParse(body)
      if (!message.success) {
        return []
      }
      const text = message.data.blocks
        .map((block) => textBlock.safeParse(block).data?.text ?? '')
        .join('')
        .slice(0, 16000)
      return text ? [{ id: itemId, role: message.data.role, text }] : []
    })
    return { messages, busy }
  }
  return {
    catalog,
    run,
    owns,
    present: (target: Share) => {
      try {
        return Boolean(accepted(target))
      } catch {
        return false
      }
    }
  }
}

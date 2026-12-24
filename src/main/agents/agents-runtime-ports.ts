// The real ports of the Agents service: the host's bot controller and records, its items store, its
// Floors (Orca Projects) and the native chat host. Nothing here talks to a cloud service.
import { BOT_TEMPLATES, botTemplate } from '../../shared/bots/bot-templates'
import { isBotAgent } from '../../shared/bot-types'
import { BOT_TEMPLATE_SKILL_TEXT } from '../bots/bot-template-skill-text'
import { botTemplateCreation } from '../bots/bot-template-create'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { changeManagedBotTools } from './agents-managed-tools'
import { botShareCreateDeps } from '../runtime/rpc/methods/bots-share-create-deps'
import { homeExecutionBoundary } from './agents-execution-boundary'
import { requireStructuredHost, runtimeBotChats, startBotSession } from '../bots/bot-chat-session'
import { readChatText } from './agents-chat-journal'
import { readQuickReply } from './agents-quick-reply'
import { prepareChatMerge } from './agents-merge-runtime'
import { AgentsError } from './agents-error'
import {
  createCanonicalSessionResolver,
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { createChatOrcaSessionIdResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import { botDispatches } from '../bots/bot-chat-dispatches'
import { chatPaneKey } from '../../shared/agent-session/view/structured-agent-session-projection'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentActor, AgentBotLite, AgentsPorts } from './agents-ports'

function liteOf(bot: {
  id: string
  name: string
  agent: string
  chatSessionId: string | null
  folderWorkspaceId?: string
  projectId?: string
  templateId?: string
  createdAt: number
}): AgentBotLite {
  return {
    id: bot.id,
    name: bot.name,
    agent: bot.agent,
    chatSessionId: bot.chatSessionId,
    folderWorkspaceId: bot.folderWorkspaceId,
    ...(bot.projectId ? { projectId: bot.projectId } : {}),
    ...(bot.templateId ? { templateId: bot.templateId } : {}),
    createdAt: bot.createdAt
  }
}

export function runtimeAgentsPorts(runtime: OrcaRuntimeService): AgentsPorts {
  return {
    now: Date.now,
    bots: {
      list: () => runtime.bots.list().map(liteOf),
      get: (id) => {
        const bot = runtime.bots.list().find((entry) => entry.id === id)
        return bot ? liteOf(bot) : null
      },
      create: async ({ name, agent, templateId }) => {
        if (!isBotAgent(agent)) {
          throw new AgentsError('invalid_argument', 'This agent engine is not available.')
        }
        const builtin = templateId ? botTemplate(templateId) : null
        if (builtin) {
          // Orca's own approved setup path for a built-in template (its note and schedules turned OFF); its skills are
          // left out here so they reach the instance only through the policy's authorized skills.
          const made = botTemplateCreation(botShareCreateDeps(runtime), {
            name,
            agent,
            fromTemplate: { id: builtin.id, skills: [] }
          })
          const bot = await runtime.bots.create(made.params, made.origin)
          return liteOf(await made.finish(bot))
        }
        return liteOf(await runtime.bots.create({ name, agent }))
      },
      rename: async (id, name) => liteOf(await runtime.bots.update(id, { name })),
      ensureHome: (id) => {
        runtime.bots.assertEnabled()
        return runtimeBotChats(runtime).openForView(id, 'owner')
      }
    },
    floors: {
      // Hidden or unknown Floors read as absent: the same visibility the Projects list already applies.
      get: (floorId, _actor: AgentActor) => {
        const project = runtime
          .requireStore()
          .getProjects?.()
          .find((entry) => entry.id === floorId)
        return project ? { id: project.id, name: project.displayName } : null
      }
    },
    chats: {
      prepareMerge: (ids, retiring) => prepareChatMerge(runtime, ids, retiring),
      rootOf: (id) => createChatOrcaSessionIdResolver(readAgentSessionRecordStore())(id),
      dispatches: (leads) => {
        const records = readAgentSessionRecordStore()
        const sessions = new Map(leads)
        for (const [id, lead] of leads) {
          for (const sessionId of resolveLineageRunningSession(records, id).lineage) {
            sessions.set(sessionId, lead)
          }
        }
        const panes = new Map([...sessions].map(([id, lead]) => [chatPaneKey(id), lead]))
        return botDispatches(
          runtime.getOrchestrationDb(),
          (id) => sessions.get(id) ?? null,
          (pane) => panes.get(pane) ?? null,
          { orcaSessionIds: [...sessions.keys()], paneKeys: [...panes.keys()] }
        )
      },
      read: async (input) => {
        if (!readAgentSessionRecordStore()) {
          await requireStructuredHost(runtime)
        }
        const records = readAgentSessionRecordStore()
        const pinned = input.throughSessionId
        if (
          pinned &&
          (!records?.getRecord(pinned) ||
            createChatOrcaSessionIdResolver(records)(pinned) !== input.chatId)
        ) {
          throw new AgentsError('unavailable', 'The original chat history is unavailable.')
        }
        return readChatText(runtime, {
          ...input,
          chatId: pinned ?? createCanonicalSessionResolver(records)(input.chatId)
        })
      },
      quickReply: (input) => readQuickReply(runtime, input),
      send: async ({ botId, chatId, text, messageId, beforeDelivery, typedBy, admitted }) => {
        const sessionId = createCanonicalSessionResolver(readAgentSessionRecordStore())(chatId)
        const delivery = await runtimeBotChats(runtime).sendToSession(botId, sessionId, text, {
          messageId,
          beforeDelivery,
          typedBy,
          admitted
        })
        if (delivery.outcome.kind === 'refused') {
          throw new AgentsError('unavailable', 'This chat could not accept the message.')
        }
      },
      locationOf: (chatId) =>
        readAgentSessionRecordStore()?.getRecord(chatId)?.location.workspaceId ?? null,
      ensureFloorChat: async ({ bot, chatId, floorName, workspaceKey }) => {
        const records = readAgentSessionRecordStore()
        if (records?.getRecord(chatId)) {
          return { persisted: true }
        }
        const full = runtime.bots.list().find((entry) => entry.id === bot.id)
        if (!full || full.agent !== bot.agent) {
          throw new AgentsError(
            'unavailable',
            'The bot or its engine changed before the chat opened.'
          )
        }
        // At rest: the chat is stored and named, and no provider session starts until someone writes in it.
        await startBotSession(runtime, full, {
          sessionId: chatId,
          background: true,
          userConversationName: floorName,
          // Its own Floor-scoped workspace: never the Home, so the Home Chat's tab and this chat's tab never meet.
          workspaceSelector: `id:${workspaceKey}`
        })
        const created = readAgentSessionRecordStore()?.getRecord(chatId)
        return {
          persisted:
            created?.provider === bot.agent && created.location.workspaceId === workspaceKey
        }
      }
    },
    workspaces: {
      ensureFloorWorkspace: async ({ bot, floorName }) => {
        if (!isBotAgent(bot.agent)) {
          throw new AgentsError('unavailable', 'This agent engine is not available.')
        }
        // The existing hidden-home mechanism (the one a bot group's home uses): one folder workspace in the hidden Bots
        // group, made only now, when the chat is first opened or written in.
        const home = await runtime.bots.createGroupHome(`${bot.name} - ${floorName}`, bot.agent)
        return { folderWorkspaceId: home.folderWorkspaceId, folder: home.folder }
      }
    },
    items: {
      add: async (input) => {
        const outcome = await runtime.botItems.store().add(
          {
            uid: input.uid,
            ownerBotId: input.ownerBotId,
            chatId: input.chatId,
            source: runtime.botItems.chatSource(
              runtime.bots.list().find((bot) => bot.id === input.ownerBotId)!,
              input.chatId,
              (id: string) => runtime.botItems.chatRootOf(id),
              runtime.botItems.chatTitleOf(input.chatId)
            ),
            ...(input.madeBy ? { madeBy: input.madeBy } : {}),
            title: input.title,
            ...(input.description ? { description: input.description } : {}),
            status: 'planned',
            links: []
          },
          { kind: 'bot', botId: input.ownerBotId, chatId: input.chatId }
        )
        return { uid: outcome.uid }
      },
      reassign: async (input) => {
        await runtime.botItems
          .store()
          .reassign(
            input.uid,
            { kind: 'bot', botId: input.toBotId, name: input.toBotName, chatId: input.chatId },
            { kind: 'owner' },
            input.note ? { note: input.note } : {}
          )
      }
    },
    builtinSkills: () => ({ ...BOT_TEMPLATE_SKILL_TEXT }),
    execution: homeExecutionBoundary({
      homeOf: (lite) => {
        const bot = runtime.bots.list().find((entry) => entry.id === lite.id)
        if (!bot) {
          throw new Error('bot_not_found')
        }
        return botHomeFolder(bot, botsRootFolder())
      },
      fs: localBotHomeFilesystem,
      changeTools: (home, change) => changeManagedBotTools(runtime, home, change),
      settings: {
        isHostMcpOn: (id) =>
          runtime.bots.list().find((entry) => entry.id === id)?.hostMcpServers === true,
        turnHostMcpOff: async (id) => {
          await runtime.bots.update(id, { hostMcpServers: false })
        },
        setTidyUp: async (id, on) => {
          await runtime.bots.update(id, { tidyUp: { on } })
        },
        endFirstRun: (id) => runtime.bots.endFirstRun(id)
      }
    }),
    builtinTemplates: () =>
      BOT_TEMPLATES.map((template) => ({
        id: template.id,
        name: template.name,
        content: {
          instructions: `${template.line}\n\n${template.does}`,
          context: '',
          skills: [...template.skills],
          memory: 'own' as const,
          tools: []
        }
      }))
  }
}

import { botGroupSessionMembershipCurrent } from '../bots/bot-group-session-access'
import {
  agentChatAccess,
  agentSessionScope,
  agentWorkspaceScope
} from '../agents/agents-session-access'
import { scopedBot, sessionSkillKey } from '../bots/bot-satellite-sessions'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { OrcaRuntimeService } from './orca-runtime'
import { sessionRepliesInSlack } from '../external-conversations/external-conversation-links'
import { createBotLookupIndex } from '../../shared/bots/bot-lookup-index'
import { botLinkedSkillsFolder } from '../bots/bot-skill-projects'
import { mergeBotEffectiveSkillRepoIds } from '../bots/bot-project-runtime-env'
import { botStructuredSessionWiring, type WiredBot } from '../bots/bot-structured-session-wiring'
import { canAuthorizeLookAroundMcp } from '../bots/bot-look-around-runtime'
import { lookAroundControlServer } from '../mcp-servers/orca-control-server'
import { SessionMcpTools } from '../mcp-servers/session-mcp-tools'
import { botChatJournal } from '../bots/bot-chat-reads'
import type { RuntimeStore } from './construction/runtime-store-contract'
import type { AdmittedMessage } from '../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import { isStructuredAttentionMuted } from './agent-session/lifecycle/structured-agent-session-mobile-attention'
import { readHostBotWorkspacePlace } from '../bots/bot-workspace-place'
import { loadedBotGroupHomeFolderIds } from '../bots/bot-group-runtime'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../shared/execution-host/execution-host'
import type { BotWorkspacePlace } from '../../shared/bots/bot-spawned-agent-mute'
import { listeningClients } from './orchestration/federation/client-asks/client-ask-listeners'
import { OrcaRuntimeWithBots } from './orca-runtime-bots'
import { structuredWorkerBotPrincipal } from '../bots/bot-worker-principal'

/** The bot side of the structured chat host and phone attention, layered on the bots it reads. */
export abstract class OrcaRuntimeWithBotSessionHost extends OrcaRuntimeWithBots {
  protected abstract scrubBotToolSecrets(bot: WiredBot): Promise<void>

  /** A bot session's gate on a queued message; the runtime overrides it. */
  protected assertStructuredQueuedMessageAllowed(_sessionId: string, _messageId: string): void {}

  private readonly wiredBotLookup = createBotLookupIndex(() => this.wiredBots())

  /** The linked-project skills folder every chat of the bot homed at this workspace loads. */
  botLinkedSkillsFolderOfHome(workspaceId: string | null | undefined): string | null {
    const original = this.wiredBotLookup.byHome(workspaceId)
    if (!original || !workspaceId) {
      return null
    }
    const satellite = folderWorkspaceKey(original.folderWorkspaceId) !== workspaceId
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the concrete runtime owns its Agents store.
    const runtime = this as unknown as OrcaRuntimeService
    const scope = satellite ? agentWorkspaceScope(runtime, workspaceId) : null
    if (satellite && !scope) {
      return null
    }
    const bot = scopedBot(original, scope)
    const effective = this.store
      ? mergeBotEffectiveSkillRepoIds(bot, this.store)
      : (bot.skillProjects ?? [])
    // Unlinking every project hides its skills at once, before the folder's links are removed.
    return effective.length > 0 ? botLinkedSkillsFolder(sessionSkillKey(bot.id, scope)) : null
  }

  /** The bots on this host's store, read per call. */
  protected wiredBots(): readonly WiredBot[] {
    return this.store?.getBots?.() ?? []
  }

  /** The structured host's bot side: their sessions' tools and memory, Look around, and the queued-message gate. */
  protected botStructuredSessionHostDeps(store: () => RuntimeStore) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the concrete runtime owns its Agents store.
    const runtime = this as unknown as OrcaRuntimeService
    const wiring = botStructuredSessionWiring({
      agentScope: (sessionId, workspaceId) => agentSessionScope(runtime, sessionId, workspaceId),
      workerControlOwner: (sessionId) => structuredWorkerBotPrincipal(this, sessionId),
      store,
      botsAtInstall: this.store?.getBots?.() ?? [],
      bots: this.bots,
      chats: botChatJournal(),
      work: this.botWork,
      lookAround: this.lookAround,
      requestTurnEnded: (sessionId, turnId, ended) =>
        this.botSessions.turnEnded(sessionId, turnId, ended),
      turnReplied: (sessionId, turnId) => this.botSessions.turnReplied(sessionId, turnId),
      recentChats: (botId, sessionId) => this.botSessions.recentChats(botId, sessionId),
      unansweredQuestionNote: (...args) => this.botSessions.unansweredQuestionNote(...args),
      botChats: (bot, sessionId) => this.botSessions.chatsOf(bot, sessionId),
      pairedBotRosters: this.pairedBotRosters.read,
      clientName: (installationId) => listeningClients(this, installationId)[0]?.name ?? null,
      scrubToolSecrets: (bot) => this.scrubBotToolSecrets(bot)
    })
    return {
      agentChats: agentChatAccess(runtime),
      owedItemAttachmentUploads: (stateDirectory: string, root: string) =>
        this.botItems.owedCommentAttachmentUploads(stateDirectory, root),
      ...wiring,
      resolveSessionToolServers: async (
        ...args: Parameters<typeof wiring.resolveSessionToolServers>
      ) => {
        const [record] = args
        const { sessionId } = record
        const botId = this.lookAround.botOfLook(sessionId)
        if (botId === null) {
          return wiring.resolveSessionToolServers(...args)
        }
        const live = () => this.bots.enabled() && canAuthorizeLookAroundMcp(this, botId, sessionId)
        const bot = this.wiredBotLookup.byHome(record.location.workspaceId)
        const control =
          bot?.id === botId && live() ? await lookAroundControlServer(sessionId, botId, live) : null
        return control ? SessionMcpTools.forLookAround(control, botId) : SessionMcpTools.none
      },
      assertQueuedMessageAllowed: (sessionId: string, messageId: string) => {
        agentSessionScope(runtime, sessionId)
        this.assertStructuredQueuedMessageAllowed(sessionId, messageId)
      },
      onMessageAdmitted: (message: AdmittedMessage) => this.onChatMessageAdmitted(message),
      teammateListsChat: (sessionId: string, workspaceId: string) =>
        this.teammateListsChat(sessionId, workspaceId),
      // The read gate's group membership, so published command availability follows it.
      sessionMembershipCurrent: (sessionId: string) =>
        botGroupSessionMembershipCurrent(
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this abstract base is only ever instantiated as OrcaRuntimeService, its sole concrete subclass.
          this as unknown as OrcaRuntimeService,
          sessionId
        )
    }
  }

  abstract onChatMessageAdmitted(message: AdmittedMessage): void

  abstract isWorkspaceNotificationMuted(workspaceId: string): boolean

  readBotWorkspacePlace(
    workspaceId: string,
    executionHostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID
  ): BotWorkspacePlace {
    return readHostBotWorkspacePlace(this.store, workspaceId, executionHostId, () =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this abstract base is only ever instantiated as OrcaRuntimeService.
      loadedBotGroupHomeFolderIds(this as unknown as OrcaRuntimeService)
    )
  }

  /** A chat's phone attention: muted by its workspace's filters or its bot's switches, with its group room. */
  protected botAttentionDeliveryDeps() {
    const isWorkspaceMuted = (id: string) => this.isWorkspaceNotificationMuted(id)
    type Muted = Parameters<typeof isStructuredAttentionMuted>
    return {
      isMuted: (scope: Muted[1], news: Muted[2]) =>
        isStructuredAttentionMuted(
          { isWorkspaceMuted, bots: () => this.wiredBotLookup.byHomeList(scope.workspaceId) },
          scope,
          news
        ),
      readBotWorkspacePlace: (scope: Muted[1]) =>
        this.readBotWorkspacePlace(scope.workspaceId, scope.executionHostId),
      readBotGroupRoom: (sessionId: string) => this.botSessions.groupRoomOf(sessionId),
      repliesInSlack: (id: string) => !!this.store && sessionRepliesInSlack(this.store, id)
    }
  }
}

import { registerBotSatelliteWorkspace } from '../../shared/bots/bot-homes'
import type { AgentChatInstance, AgentsChatRpc } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsAccess } from './agents-access'

export class AgentsParallelChats {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess,
    private readonly authorizeChat: (actor: AgentActor, id: string) => AgentChatInstance
  ) {}

  async addHome(
    actor: AgentActor,
    input: AgentsChatRpc['agents.chat.addHome'][0]
  ): Promise<AgentChatInstance> {
    const { instanceId, primaryChatId, primaryFolderId, engine, requestKey } = input
    const primary = `folder:${primaryFolderId}`
    const check = () => {
      this.users.requireCurrent(actor)
      this.users.requireOwner(actor)
      if (actor.userId !== input.expectedUserId || actor.orgId !== input.expectedOrganizationId) {
        throw new AgentsError('revoked', 'The signed-in account changed.')
      }
      const bot = this.access.authorizeChatGroup(actor, { instanceId })
      if (
        bot.chatSessionId !== primaryChatId ||
        bot.folderWorkspaceId !== primaryFolderId ||
        bot.agent !== engine ||
        this.repo.ports.chats.locationOf(primaryChatId) !== primary ||
        this.repo.chats.isRetired(primaryChatId) ||
        !this.repo.chats.find(primaryChatId, instanceId)?.main
      ) {
        throw new AgentsError('unavailable', 'The original Home is unavailable or has changed.')
      }
    }
    check()
    const scope = { instanceId, role: 'home' as const }
    // Remember the reservation in the same transaction. Workspace, session and tab can each retry.
    const reserved = await this.repo.idempotent(
      actor,
      'chat.addHome',
      requestKey,
      { instanceId, primaryChatId, primaryFolderId, engine },
      async ({ remember }) =>
        this.repo.transaction(() => {
          const id = this.repo.chats.reserve(scope)
          remember(id)
          return id
        }),
      (id) => this.authorizeChat(actor, id)
    )
    check()
    if (
      reserved.main ||
      reserved.role !== 'home' ||
      reserved.instanceId !== instanceId ||
      reserved.floorId ||
      reserved.leadChatId ||
      reserved.ordinal < 2 ||
      reserved.chatId === primaryChatId ||
      reserved.workspaceId === primary
    ) {
      throw new AgentsError('unavailable', 'The reserved Home is unavailable.')
    }
    const opened = await this.openReserved(actor, reserved, check)
    check()
    if (
      !opened.persisted ||
      !opened.workspaceId ||
      opened.workspaceId === primary ||
      opened.chatId !== reserved.chatId ||
      this.repo.ports.chats.locationOf(opened.chatId) !== opened.workspaceId
    ) {
      throw new AgentsError('unavailable', 'The new Home is unavailable.')
    }
    return opened
  }

  async openReserved(
    actor: AgentActor,
    chat: AgentChatInstance,
    validateHome?: () => void
  ): Promise<AgentChatInstance> {
    const { instanceId, floorId, chatId } = chat
    const prior = this.repo.chatLocks.get(chatId)
    const run = (async () => {
      await prior?.catch(() => undefined)
      const bot = this.access.chatBot(actor, instanceId, floorId)
      await this.repo.exec.ensureInForce(instanceId)
      validateHome?.()
      const latest = this.authorizeChat(actor, chatId)
      let workspaceKey = latest.workspaceId
      const stored = this.repo.ports.chats.locationOf(chatId)
      if (stored && stored !== workspaceKey) {
        throw new AgentsError('unavailable', 'This chat belongs to a different workspace.')
      }
      const floorName = floorId ? this.users.floorFor(floorId, actor)!.name : null
      const title = floorName ? `${floorName} · ${latest.name}` : latest.name
      if (!workspaceKey) {
        const made = await this.repo.ports.workspaces.ensureFloorWorkspace({
          bot,
          floorId,
          floorName: title
        })
        this.repo.db
          .prepare(
            'UPDATE agents_parallel_chat SET folder_workspace_id = ? WHERE chat_id = ? AND folder_workspace_id IS NULL'
          )
          .run(made.folderWorkspaceId, chatId)
        workspaceKey = this.authorizeChat(actor, chatId).workspaceId!
      }
      validateHome?.()
      if (validateHome && workspaceKey === `folder:${bot.folderWorkspaceId}`) {
        throw new AgentsError('unavailable', 'The new Home requires a separate workspace.')
      }
      registerBotSatelliteWorkspace(instanceId, workspaceKey)
      if (stored && latest.persisted) {
        return
      }
      const done = await this.repo.ports.chats.ensureFloorChat({
        bot,
        floorId,
        floorName: title,
        chatId,
        actor,
        workspaceKey
      })
      if (!done.persisted) {
        throw new AgentsError('unavailable', 'This chat could not be opened.')
      }
      this.repo.db
        .prepare('UPDATE agents_parallel_chat SET persisted = 1 WHERE chat_id = ?')
        .run(chatId)
    })()
    this.repo.chatLocks.set(chatId, run)
    try {
      await run
    } finally {
      if (this.repo.chatLocks.get(chatId) === run) {
        this.repo.chatLocks.delete(chatId)
      }
    }
    return this.authorizeChat(actor, chatId)
  }
}

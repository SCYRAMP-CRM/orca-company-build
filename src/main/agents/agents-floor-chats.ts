import { registerBotSatelliteWorkspace } from '../../shared/bots/bot-homes'
import type { AgentFloorChat, AgentFloorLink } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsAccess } from './agents-access'
import type { AgentsFloorLinks } from './agents-floor-links'

export class AgentsFloorChats {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess,
    private readonly floors: AgentsFloorLinks
  ) {}

  /** Link first (durable), then make the chat (idempotent by its stable id), then mark it persisted. */
  async assignFloor(
    actor: AgentActor,
    input: { instanceId: string; floorId?: string; projectId?: string; requestKey: string }
  ): Promise<AgentFloorLink> {
    const floorId = this.floors.floorIdOf(input)
    return this.repo.idempotent(
      actor,
      'floors.assign',
      input.requestKey,
      { i: input.instanceId, f: floorId },
      async () => {
        const row = this.access.instanceRow(actor, input.instanceId)
        if (!this.access.canWriteInstance(actor, row)) {
          throw new AgentsError('forbidden', 'You cannot assign this agent.')
        }
        const floor = this.users.floorFor(floorId, actor)
        if (!floor) {
          throw new AgentsError('not_found', 'Floor not found.')
        }
        this.floors.linkFloorOnly(input.instanceId, floor.id, floor.name)
        return `${input.instanceId}|${floorId}`
      },
      () => this.floors.readLink(actor, input.instanceId, floorId)
    )
  }

  /** The instance's Home chat, made at rest the first time something needs it. Separate from every Floor chat. */
  async homeChatOf(instanceId: string): Promise<string> {
    const existing = this.repo.ports.bots.get(instanceId)?.chatSessionId
    if (existing) {
      return existing
    }
    try {
      return await this.repo.ports.bots.ensureHome(instanceId)
    } catch {
      throw new AgentsError('unavailable', 'This agent has no Home chat and one could not be made.')
    }
  }

  /**
   * Link, then (lazily, once) the pair's own Floor-scoped workspace and the chat's stored session in it. Idempotent by the
   * stable chat id and by the workspace row: a retry, a reload, a relink or two simultaneous opens end in one of each.
   */
  async linkAndEnsureChat(
    actor: AgentActor,
    instanceId: string,
    floorId: string,
    floorName: string
  ): Promise<AgentFloorChat> {
    this.access.chatBot(actor, instanceId)
    if (
      !this.users.floorFor(floorId, actor) ||
      this.repo.db
        .prepare(
          "SELECT 1 FROM agents_floor_link WHERE instance_id = ? AND floor_id = ? AND state = 'unlinked'"
        )
        .get(instanceId, floorId)
    ) {
      throw new AgentsError('not_found', 'Floor not found.')
    }
    const chat = this.floors.linkFloorOnly(instanceId, floorId, floorName)
    const chatId = chat.chatId
    const prior = this.repo.chatLocks.get(chatId)
    const run = (async () => {
      await prior?.catch(() => undefined)
      const bot = this.repo.ports.bots.get(instanceId)
      if (!bot) {
        throw new AgentsError('not_found', 'The agent is gone.')
      }
      await this.repo.exec.ensureInForce(instanceId)
      this.access.chatBot(actor, instanceId, floorId)
      let workspaceKey = this.floors.floorWorkspaceKey(instanceId, floorId)
      const stored = this.repo.ports.chats.locationOf(chatId)
      if (!workspaceKey && stored?.startsWith('folder:')) {
        // Reuse the existing mapping: a chat already stored somewhere keeps its place, nothing is moved or duplicated.
        this.repo.db
          .prepare(
            'INSERT OR IGNORE INTO agents_floor_workspace (instance_id, floor_id, folder_workspace_id, folder, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .run(instanceId, floorId, stored.slice('folder:'.length), '', this.repo.ports.now())
        workspaceKey = stored
        registerBotSatelliteWorkspace(instanceId, workspaceKey)
      }
      if (!workspaceKey) {
        const made = await this.repo.ports.workspaces.ensureFloorWorkspace({
          bot,
          floorId,
          floorName
        })
        this.repo.db
          .prepare(
            'INSERT OR IGNORE INTO agents_floor_workspace (instance_id, floor_id, folder_workspace_id, folder, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .run(instanceId, floorId, made.folderWorkspaceId, made.folder, this.repo.ports.now())
        workspaceKey = this.floors.floorWorkspaceKey(instanceId, floorId)!
        registerBotSatelliteWorkspace(instanceId, workspaceKey)
      }
      this.access.chatBot(actor, instanceId, floorId)
      const done = await this.repo.ports.chats.ensureFloorChat({
        bot,
        floorId,
        floorName,
        chatId,
        actor,
        workspaceKey
      })
      if (done.persisted) {
        this.repo.db
          .prepare(
            'UPDATE agents_floor_chat SET persisted = 1 WHERE instance_id = ? AND floor_id = ?'
          )
          .run(instanceId, floorId)
      }
    })()
    this.repo.chatLocks.set(chatId, run)
    try {
      await run
    } finally {
      if (this.repo.chatLocks.get(chatId) === run) {
        this.repo.chatLocks.delete(chatId)
      }
    }
    this.access.chatBot(actor, instanceId, floorId)
    return this.floors.chatRow(instanceId, floorId)!
  }

  async unassignFloor(
    actor: AgentActor,
    input: { instanceId: string; floorId?: string; projectId?: string; requestKey: string }
  ): Promise<AgentFloorLink> {
    const floorId = this.floors.floorIdOf(input)
    if (!this.users.floorFor(floorId, actor)) {
      throw new AgentsError('not_found', 'Floor not found.')
    }
    return this.repo.idempotent(
      actor,
      'floors.unassign',
      input.requestKey,
      { i: input.instanceId, f: floorId },
      async () => {
        const row = this.access.instanceRow(actor, input.instanceId)
        if (!this.access.canWriteInstance(actor, row)) {
          throw new AgentsError('forbidden', 'You cannot change this agent.')
        }
        this.repo.transaction(() => {
          const link = this.repo.db
            .prepare('SELECT state FROM agents_floor_link WHERE instance_id = ? AND floor_id = ?')
            .get(input.instanceId, floorId)
          if (!link) {
            throw new AgentsError('not_found', 'That agent is not linked to that floor.')
          }
          // The chat row stays: history is kept and a relink reuses the same chat.
          this.repo.db
            .prepare(
              `UPDATE agents_floor_link SET state = 'unlinked', unlinked_at = ? WHERE instance_id = ? AND floor_id = ? AND state = 'linked'`
            )
            .run(this.repo.ports.now(), input.instanceId, floorId)
        })
        return `${input.instanceId}|${floorId}`
      },
      () => this.floors.readLink(actor, input.instanceId, floorId)
    )
  }

  /** Reaches the one persisted main chat of a linked pair, making it when it is missing. No provider session starts. */
  async openFloorChat(
    actor: AgentActor,
    input: { instanceId: string; floorId?: string; projectId?: string }
  ): Promise<AgentFloorChat> {
    const floorId = this.floors.floorIdOf(input)
    const floor = this.users.floorFor(floorId, actor)
    if (!floor) {
      throw new AgentsError('not_found', 'Floor not found.')
    }
    const link = this.repo.db
      .prepare(`SELECT state FROM agents_floor_link WHERE instance_id = ? AND floor_id = ?`)
      .get(input.instanceId, floorId)
    if (!link || link.state !== 'linked') {
      throw new AgentsError('not_found', 'That agent is not linked to that floor.')
    }
    this.access.chatBot(actor, input.instanceId, floorId)
    return this.linkAndEnsureChat(actor, input.instanceId, floorId, floor.name)
  }
}

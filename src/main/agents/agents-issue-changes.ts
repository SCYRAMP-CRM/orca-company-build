import { createHash } from 'node:crypto'
import type { AgentIssue } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import { str, num, nullableStr } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsAccess } from './agents-access'
import type { AgentsFloorLinks } from './agents-floor-links'
import type { AgentsFloorChats } from './agents-floor-chats'
import type { AgentsIssues } from './agents-issues'

export class AgentsIssueChanges {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess,
    private readonly floors: AgentsFloorLinks,
    private readonly floorChats: AgentsFloorChats,
    private readonly issues: AgentsIssues
  ) {}

  async createIssue(
    actor: AgentActor,
    input: {
      title: string
      description?: string
      floorId?: string | null
      projectId?: string | null
      crmProjectId?: string | null
      assigneeInstanceId: string
      originChatId?: string
      originInstanceId?: string
      requestKey: string
    }
  ): Promise<AgentIssue> {
    const title = input.title?.trim()
    if (!title || title.length > 200) {
      throw new AgentsError('invalid_argument', 'A goal needs a title of up to 200 characters.')
    }
    const wantsFloor = input.floorId?.trim() || input.projectId?.trim() || null
    const floorId = wantsFloor ? this.floors.floorIdOf(input) : null
    const crm = input.crmProjectId?.trim() || null
    return this.repo.idempotent(
      actor,
      'issues.create',
      input.requestKey,
      {
        t: title,
        d: input.description,
        f: floorId,
        c: crm,
        a: input.assigneeInstanceId,
        oc: input.originChatId,
        oi: input.originInstanceId
      },
      async () => {
        const uid = `issue-${createHash('sha256').update(`${actor.userId}\0issues.create\0${input.requestKey}`).digest('hex').slice(0, 32)}`
        const assigneeRow = this.access.instanceRow(actor, input.assigneeInstanceId)
        let floorName: string | null = null
        if (floorId) {
          const floor = this.users.floorFor(floorId, actor)
          if (!floor) {
            throw new AgentsError('not_found', 'Floor not found.')
          }
          floorName = floor.name
        }
        const originRow = input.originInstanceId
          ? this.access.instanceRow(actor, input.originInstanceId)
          : assigneeRow
        // The issue lives in the assignee's chat for that Floor, or its Home when it is standalone.
        let chatId: string
        if (floorId) {
          const chat = await this.floorChats.linkAndEnsureChat(
            actor,
            input.assigneeInstanceId,
            floorId,
            floorName!
          )
          chatId = chat.chatId
        } else {
          chatId = await this.floorChats.homeChatOf(input.assigneeInstanceId)
        }
        const originChat = input.originChatId ?? chatId
        if (!this.repo.db.prepare('SELECT 1 FROM items WHERE uid = ?').get(uid)) {
          await this.repo.ports.items.add({
            uid,
            ownerBotId: input.assigneeInstanceId,
            chatId,
            title,
            ...(input.description ? { description: input.description } : {}),
            madeBy: { botId: str(originRow.bot_id), chatId: originChat }
          })
        }
        this.repo.db
          .prepare(
            `INSERT OR IGNORE INTO agents_issue (item_uid, creator_user_id, origin_chat_id, origin_instance_id, origin_template_id, origin_template_version, floor_id, floor_name, crm_project_id, crm_project_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
          )
          .run(
            uid,
            actor.userId,
            originChat,
            str(originRow.bot_id),
            nullableStr(originRow.template_id),
            originRow.template_version == null ? null : num(originRow.template_version),
            floorId,
            floorName,
            crm,
            this.repo.ports.now()
          )
        return uid
      },
      (id) => this.issues.getIssue(actor, id)
    )
  }

  async reassignIssue(
    actor: AgentActor,
    input: { issueId: string; toInstanceId: string; note?: string; requestKey: string }
  ): Promise<AgentIssue> {
    return this.repo.idempotent(
      actor,
      'issues.reassign',
      input.requestKey,
      input,
      async () => {
        const issue = this.issues.getIssue(actor, input.issueId)
        const target = this.access.instanceRow(actor, input.toInstanceId)
        const mine =
          actor.role === 'owner' ||
          issue.creatorUserId === actor.userId ||
          this.access.canWriteInstance(
            actor,
            this.access.instanceRow(actor, issue.assignee.instanceId)
          )
        if (!mine) {
          throw new AgentsError('forbidden', 'You cannot reassign this goal.')
        }
        const chatId = issue.floor
          ? (
              await this.floorChats.linkAndEnsureChat(
                actor,
                input.toInstanceId,
                issue.floor.id,
                issue.floor.name ?? issue.floor.id
              )
            ).chatId
          : await this.floorChats.homeChatOf(input.toInstanceId)
        if (issue.assignee.instanceId !== input.toInstanceId) {
          await this.repo.ports.items.reassign({
            uid: input.issueId,
            toBotId: input.toInstanceId,
            toBotName: this.repo.ports.bots.get(input.toInstanceId)?.name ?? str(target.name),
            chatId,
            ...(input.note ? { note: input.note } : {})
          })
        }
        return input.issueId
      },
      (id) => this.issues.getIssue(actor, id)
    )
  }

  async changeParticipant(
    actor: AgentActor,
    input: {
      issueId: string
      participant: { kind: 'instance' | 'user'; id: string }
      requestKey: string
    },
    add: boolean
  ): Promise<AgentIssue> {
    return this.repo.idempotent(
      actor,
      add ? 'issues.addParticipant' : 'issues.removeParticipant',
      input.requestKey,
      input,
      async () => {
        const issue = this.issues.getIssue(actor, input.issueId)
        if (
          actor.role !== 'owner' &&
          issue.creatorUserId !== actor.userId &&
          !this.access.canWriteInstance(
            actor,
            this.access.instanceRow(actor, issue.assignee.instanceId)
          )
        ) {
          throw new AgentsError('forbidden', 'You cannot change who is on this goal.')
        }
        const { kind, id } = input.participant
        if (kind === 'instance') {
          this.access.instanceRow(actor, id)
        } else if (!this.users.actorOf(id)) {
          throw new AgentsError('not_found', 'That person is not in this organization.')
        }
        if (add) {
          this.repo.db
            .prepare(
              'INSERT OR IGNORE INTO agents_issue_participant (item_uid, kind, ref_id, added_at) VALUES (?, ?, ?, ?)'
            )
            .run(input.issueId, kind, id, this.repo.ports.now())
        } else {
          this.repo.db
            .prepare(
              'DELETE FROM agents_issue_participant WHERE item_uid = ? AND kind = ? AND ref_id = ?'
            )
            .run(input.issueId, kind, id)
        }
        return input.issueId
      },
      (id) => this.issues.getIssue(actor, id)
    )
  }
}

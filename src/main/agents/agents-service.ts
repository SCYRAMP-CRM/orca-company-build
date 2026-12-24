import { randomUUID } from 'node:crypto'
import type {
  AgentChatMergeInput,
  AgentChatMergeLink,
  AgentChatMergePreview,
  AgentChatMergeResult,
  AgentChatMessage,
  AgentsChatRpc,
  AgentsQuickRpc,
  AgentPage
} from '../../shared/agents/agents-contract'
import { AgentsHomePrefixes } from './agents-home-prefixes'
import { AgentsError } from './agents-error'
import { captureAgentsSnapshot } from './agents-capture-snapshot'
import type { AgentsExecution } from './agents-execution'
import type { AgentActor } from './agents-ports'
import { num, limitOf, offsetOf, cursorOf } from './agents-values'
import { AgentsOwnerTemplates } from './agents-owner-templates'
import { AgentsServiceParts } from './agents-service-parts'

export { AgentsError } from './agents-error'
export { floorChatId } from './agents-values'
export type { AgentBotLite } from './agents-ports'

/** Public Agents API. The worker owns the repositories and every request uses the host-derived actor. */
export class AgentsService extends AgentsServiceParts {
  readonly ensureOwnerUser = this.users.ensureOwnerUser.bind(this.users)
  readonly actorOf = this.users.actorOf.bind(this.users)
  readonly actorOfDevice = this.users.actorOfDevice.bind(this.users)
  readonly ownerActor = this.users.ownerActor.bind(this.users)
  whoami(actor: AgentActor) {
    // Only an authenticated actor on this worker can advertise the side-effect-free registration
    // checks. A full screen, pairing claim or cached viewer is not an Agents identity.
    this.users.requireCurrent(actor)
    return { ...this.users.whoami(actor), quickReadOnly: true as const }
  }
  readonly bindDevice = this.users.bindDevice.bind(this.users)
  readonly isProvisioned = this.users.isProvisioned.bind(this.users)
  readonly applyProvisioningFile = this.users.applyProvisioningFile.bind(this.users)
  readonly isDeviceTrusted = this.users.isDeviceTrusted.bind(this.users)
  readonly deviceRole = this.users.deviceRole.bind(this.users)
  readonly provisionDevice = this.users.provisionDevice.bind(this.users)
  readonly unbindDevice = this.users.unbindDevice.bind(this.users)
  readonly revokeDeviceLocal = this.users.revokeDeviceLocal.bind(this.users)
  readonly mayUseFloor = this.users.mayUseFloor.bind(this.users)
  readonly setFloorGrants = this.users.setFloorGrants.bind(this.users)
  readonly listUsers = this.users.listUsers.bind(this.users)

  readonly ownerTemplates = new AgentsOwnerTemplates(
    this.repo,
    this.users,
    this.templates,
    this.legacy
  )
  readonly ensureBuiltinTemplates = this.templates.ensureBuiltinTemplates.bind(this.templates)
  listTemplates(actor: AgentActor, input: Parameters<typeof this.templates.listTemplates>[1]) {
    this.users.requireCurrent(actor)
    if (!input.readOnly) {
      this.legacy.catchUp()
    }
    return this.templates.listTemplates(actor, input)
  }
  readonly getTemplate = this.templates.getTemplate.bind(this.templates)

  readonly createTemplate = this.templateChanges.createTemplate.bind(this.templateChanges)
  readonly addTemplateVersion = this.templateChanges.addTemplateVersion.bind(this.templateChanges)
  readonly setTemplateAccess = this.templateChanges.setTemplateAccess.bind(this.templateChanges)

  readonly mapLegacy = this.legacy.mapLegacy.bind(this.legacy)

  readonly listInstances = this.instances.listInstances.bind(this.instances)
  readonly getInstance = this.instances.getInstance.bind(this.instances)

  readonly createInstance = this.instanceChanges.createInstance.bind(this.instanceChanges)
  readonly renameInstance = this.instanceChanges.renameInstance.bind(this.instanceChanges)
  readonly upgradeInstance = this.instanceChanges.upgradeInstance.bind(this.instanceChanges)

  readonly satellitePairs = this.floors.satellitePairs.bind(this.floors)
  readonly listFloorsForInstance = this.floors.listFloorsForInstance.bind(this.floors)
  readonly listInstancesForFloor = this.floors.listInstancesForFloor.bind(this.floors)

  readonly assignFloor = this.floorChats.assignFloor.bind(this.floorChats)
  readonly unassignFloor = this.floorChats.unassignFloor.bind(this.floorChats)
  readonly openFloorChat = this.floorChats.openFloorChat.bind(this.floorChats)

  readonly isSatelliteChat = this.scope.isSatelliteChat.bind(this.scope)
  readonly isRetiredChat = this.scope.isRetiredChat.bind(this.scope)
  readonly redirectedChatId = this.scope.redirectedChatId.bind(this.scope)
  readonly protectsChatHistory = this.scope.protectsChatHistory.bind(this.scope)
  readonly protectedThrough = this.scope.protectedThrough.bind(this.scope)
  readonly resolveChatScope = this.scope.resolveChatScope.bind(this.scope)
  readonly memoryScope = this.scope.memoryScope.bind(this.scope)
  readonly botTreeChats = this.scope.botTreeChats.bind(this.scope)

  private readonly prefixes = new AgentsHomePrefixes(this.repo, this.users, this.access)
  readonly homeDisplays = this.prefixes.read.bind(this.prefixes)
  readonly setHomePrefix = this.prefixes.set.bind(this.prefixes)

  listChats(actor: AgentActor, input: AgentsChatRpc['agents.chat.list'][0]) {
    const page = this.chats.listChats(actor, input)
    return { ...page, items: this.prefixes.decorate(actor, input.instanceId, page.items) }
  }
  readonly addHome = this.chats.parallel.addHome.bind(this.chats.parallel)
  readonly createChat = this.chats.createChat.bind(this.chats)
  readonly openChat = this.chats.openChat.bind(this.chats)
  async chatView(actor: AgentActor, input: AgentsChatRpc['agents.chat.read'][0]) {
    const view = await this.chats.chatView(actor, input)
    return this.prefixes.decorate(actor, view.instanceId, [view])[0]!
  }
  readonly sendChat = this.chats.sendChat.bind(this.chats)

  readonly quickProviderNote = this.quick.providerNote
  async quickAsk(...args: Parameters<typeof this.quick.ask>) {
    const result = await this.quick.ask(...args)
    return result.status === 'assigned'
      ? this.prefixes.decorate(args[0], args[1].instanceId, [result])[0]!
      : result
  }
  async quickStatus(actor: AgentActor, input: AgentsQuickRpc['agents.quick.status'][0]) {
    const result = await this.quick.status(actor, input)
    return result.status === 'source'
      ? { ...result, view: this.prefixes.decorate(actor, input.instanceId, [result.view])[0]! }
      : result
  }
  quickList(actor: AgentActor, input: AgentsQuickRpc['agents.quick.list'][0]) {
    const page = this.quick.list(actor, input)
    return { ...page, items: this.prefixes.decorate(actor, input.instanceId, page.items) }
  }

  readonly listIssues = this.issues.listIssues.bind(this.issues)
  readonly getIssue = this.issues.getIssue.bind(this.issues)

  readonly createIssue = this.issueChanges.createIssue.bind(this.issueChanges)
  readonly reassignIssue = this.issueChanges.reassignIssue.bind(this.issueChanges)
  readonly changeParticipant = this.issueChanges.changeParticipant.bind(this.issueChanges)

  runtimeSnapshot() {
    return captureAgentsSnapshot(this.repo.db, this.repo.organizationId)
  }

  mergePreview(actor: AgentActor, input: AgentChatMergeInput): Promise<AgentChatMergePreview> {
    return this.merges.preview(actor, input)
  }

  mergeChats(
    actor: AgentActor,
    input: AgentsChatRpc['agents.chat.merge'][0]
  ): Promise<AgentChatMergeResult> {
    return this.merges.commit(actor, input)
  }

  mergedSources(chatId: string, botId: string, actor?: AgentActor): AgentChatMergeLink[] {
    const scope = this.scope.memoryScope(chatId, botId, actor)
    if (!scope || scope.role === 'worker') {
      return []
    }
    const root = this.repo.ports.chats.rootOf?.(chatId) ?? chatId
    return this.merges.history.sources(scope, root)
  }

  mergedHistory(
    actor: AgentActor,
    input: AgentsChatRpc['agents.chat.mergedHistory'][0]
  ): AgentPage<AgentChatMergeLink> {
    const offset = offsetOf(input.cursor)
    const page = this.merges.history.page(actor, input, offset, limitOf(input.limit))
    const after = offset + page.items.length
    return { ...page, ...(after < page.total ? { nextCursor: cursorOf(after) } : {}) }
  }

  async mergedMessages(
    actor: AgentActor,
    input: AgentsChatRpc['agents.chat.mergedMessages'][0]
  ): Promise<AgentPage<AgentChatMessage>> {
    const offset = offsetOf(input.cursor)
    const page = await this.merges.history.messages(actor, input, offset, limitOf(input.limit))
    const after = offset + page.items.length
    return { ...page, ...(after < page.total ? { nextCursor: cursorOf(after) } : {}) }
  }

  listCapabilities() {
    return { capabilities: this.repo.exec.capabilities.listCapabilities() }
  }

  putCapability(
    actor: AgentActor,
    input: Parameters<AgentsExecution['capabilities']['putCapability']>[1]
  ) {
    this.users.requireOwner(actor)
    return this.repo.exec.capabilities.putCapability(actor.userId, input)
  }

  async setCapabilityGrants(
    actor: AgentActor,
    input: { userId: string; kind: 'skill' | 'tool'; refs: string[] }
  ) {
    this.users.requireOwner(actor)
    if (!this.users.actorOf(input.userId)) {
      throw new AgentsError('not_found', 'That person is not in this organization.')
    }
    this.repo.exec.capabilities.setGrants(input.userId, input.kind, input.refs)
    // Their instances are re-applied at once: what they may use is what runs.
    for (const instanceId of this.repo.exec.instancesOf(input.userId)) {
      await this.repo.exec.apply(instanceId)
    }
    return { userId: input.userId, kind: input.kind, refs: [...new Set(input.refs)] }
  }

  instanceExecution(actor: AgentActor, instanceId: string) {
    this.access.instanceRow(actor, instanceId)
    return this.repo.exec.view(instanceId)
  }

  search(
    actor: AgentActor,
    input: { kind?: 'template' | 'instance' | 'all'; query: string; limit?: number }
  ) {
    const kind = input.kind ?? 'all'
    const limit = limitOf(input.limit)
    return {
      templates:
        kind === 'instance' ? [] : this.listTemplates(actor, { query: input.query, limit }).items,
      instances:
        kind === 'template'
          ? []
          : this.instances.listInstances(actor, { query: input.query, limit }).items
    }
  }

  counts(actor: AgentActor) {
    this.users.requireCurrent(actor)
    this.templates.ensureBuiltinTemplates()
    this.legacy.catchUp()
    const tv = this.access.templateVisibleSql(actor)
    const iv = this.access.instanceVisibleSql(actor)
    const sv = this.access.issueVisibleSql(actor)
    const n = (sql: string, ...args: (string | number)[]) =>
      num(this.repo.db.prepare(sql).get(...args)?.n)
    return {
      templates: n(`SELECT COUNT(*) AS n FROM agents_template t WHERE ${tv.sql}`, ...tv.args),
      instances: n(`SELECT COUNT(*) AS n FROM agents_instance i WHERE ${iv.sql}`, ...iv.args),
      myInstances: n(
        'SELECT COUNT(*) AS n FROM agents_instance WHERE gone = 0 AND owner_user_id = ?',
        actor.userId
      ),
      openIssues: n(
        `SELECT COUNT(*) AS n FROM items it JOIN agents_issue a ON a.item_uid = it.uid WHERE it.status NOT IN ('done','canceled') AND ${sv.sql}`,
        ...sv.args
      ),
      standaloneIssues: n(
        `SELECT COUNT(*) AS n FROM items it JOIN agents_issue a ON a.item_uid = it.uid WHERE a.floor_id IS NULL AND ${sv.sql}`,
        ...sv.args
      )
    }
  }
}

export function newRequestKey(): string {
  return randomUUID()
}

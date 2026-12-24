import type SyncDatabase from '../sqlite/sync-database'
import { AgentsChatMerges } from './agents-chat-merges'
import type { AgentsObjectStore } from './agents-object-store'
import type { AgentsPorts } from './agents-ports'
import { AgentsRepository } from './agents-repository'
import { AgentsUsers } from './agents-users'
import { AgentsAccess } from './agents-access'
import { AgentsTemplates } from './agents-templates'
import { AgentsTemplateChanges } from './agents-template-changes'
import { AgentsLegacy } from './agents-legacy'
import { AgentsInstances } from './agents-instances'
import { AgentsInstanceChanges } from './agents-instance-changes'
import { AgentsFloorLinks } from './agents-floor-links'
import { AgentsFloorChats } from './agents-floor-chats'
import { AgentsChatScopeReader } from './agents-chat-scope-reader'
import { AgentsChats } from './agents-chats'
import { AgentsIssues } from './agents-issues'
import { AgentsIssueChanges } from './agents-issue-changes'
import { AgentsQuick } from './agents-quick'

/** Domain services share a connection and receive only their direct collaborators. */
export abstract class AgentsServiceParts {
  protected readonly repo: AgentsRepository
  protected readonly users: AgentsUsers
  protected readonly access: AgentsAccess
  protected readonly templates: AgentsTemplates
  protected readonly templateChanges: AgentsTemplateChanges
  protected readonly legacy: AgentsLegacy
  protected readonly instances: AgentsInstances
  protected readonly instanceChanges: AgentsInstanceChanges
  protected readonly floors: AgentsFloorLinks
  protected readonly floorChats: AgentsFloorChats
  protected readonly scope: AgentsChatScopeReader
  protected readonly chats: AgentsChats
  protected readonly issues: AgentsIssues
  protected readonly issueChanges: AgentsIssueChanges
  protected readonly merges: AgentsChatMerges
  protected readonly quick: AgentsQuick

  constructor(
    db: SyncDatabase,
    store: AgentsObjectStore,
    ports: AgentsPorts,
    organizationId = 'org-local'
  ) {
    this.repo = new AgentsRepository(db, store, ports, organizationId)
    this.users = new AgentsUsers(this.repo)
    this.access = new AgentsAccess(this.repo, this.users)
    this.templates = new AgentsTemplates(this.repo, this.users, this.access)
    this.templateChanges = new AgentsTemplateChanges(this.repo, this.access, this.templates)
    this.legacy = new AgentsLegacy(this.repo, this.users, this.templates)
    this.instances = new AgentsInstances(this.repo, this.users, this.access, this.legacy)
    this.instanceChanges = new AgentsInstanceChanges(this.repo, this.access, this.instances)
    this.floors = new AgentsFloorLinks(this.repo, this.users, this.access, this.instances)
    this.floorChats = new AgentsFloorChats(this.repo, this.users, this.access, this.floors)
    this.scope = new AgentsChatScopeReader(this.repo, this.users)
    this.chats = new AgentsChats(this.repo, this.users, this.access, this.floors, this.floorChats)
    this.quick = new AgentsQuick(this.repo, this.access, this.chats, this.legacy, this.users)
    this.issues = new AgentsIssues(this.repo, this.users, this.access, this.legacy)
    this.issueChanges = new AgentsIssueChanges(
      this.repo,
      this.users,
      this.access,
      this.floors,
      this.floorChats,
      this.issues
    )
    this.merges = new AgentsChatMerges(db, ports, this.repo.chats, {
      authorize: (actor, group) => this.access.authorizeChatGroup(actor, group),
      busy: (id) => this.repo.chatLocks.has(id) || this.repo.sendingChats.has(id),
      open: (actor, chatId) => this.chats.openChat(actor, { chatId }),
      indexIssues: (rows) => this.legacy.indexLegacyIssues(rows),
      transaction: (write) => this.repo.transaction(write)
    })
  }
}

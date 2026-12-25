import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { ChatNameEntry } from '../../shared/chat-names/chat-names-contract'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { createChatOrcaSessionIdResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import { ChatNamesService } from './chat-names-service'
import { ChatNamesSignIn } from './chat-names-sign-in'
import { chatNameSnapshot } from './chat-names-snapshot'

const services = new WeakMap<OrcaRuntimeService, ChatNamesService>()

// Every workspace's chats, hidden ones too: a chat must not leave the list because it is out of sight.
const WORKTREE_LIMIT = 10_000

async function readChatNames(runtime: OrcaRuntimeService): Promise<ChatNameEntry[]> {
  await runtime.ensureStructuredAgentSessionHost()
  const host = getStructuredAgentSessionHost()
  if (!host) {
    // Sending a list without the chats would remove them from the CRM.
    throw new Error('this host cannot read its chats yet')
  }
  const ps = await runtime.getWorktreePs(WORKTREE_LIMIT, true, false, undefined, {
    includeSidebarHidden: true
  })
  const { store } = host.deps
  const rootOf = createChatOrcaSessionIdResolver()
  return chatNameSnapshot({
    ps,
    chats: store
      .listRecords()
      .filter((record) => host.isSessionTabVisible(record.sessionId))
      .map((record) => ({
        orcaSessionId: rootOf(record.sessionId),
        workspaceId: record.location.workspaceId,
        conversationName: record.conversationName,
        updatedAt: record.updatedAt
      })),
    workspaceName: (workspaceId) => runtime.getWorkspaceLabel(workspaceId, 'local')?.workspace,
    projectName: (workspaceId) => runtime.getWorkspaceLabel(workspaceId, 'local')?.repo
  })
}

/** The workspace that holds a chat the lists name, so a link from another computer can open it. Reads
 *  this computer's own records only; nothing is sent anywhere. */
export async function locateChat(
  runtime: OrcaRuntimeService,
  chatId: string
): Promise<{ workspaceId: string } | null> {
  await runtime.ensureStructuredAgentSessionHost()
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return null
  }
  const rootOf = createChatOrcaSessionIdResolver()
  const record = host.deps.store
    .listRecords()
    .find(
      (entry) => host.isSessionTabVisible(entry.sessionId) && rootOf(entry.sessionId) === chatId
    )
  if (record) {
    return { workspaceId: record.location.workspaceId }
  }
  const ps = await runtime.getWorktreePs(WORKTREE_LIMIT, true, false, undefined, {
    includeSidebarHidden: true
  })
  const worktree = ps.worktrees.find((entry) =>
    entry.agents.some((row) => row.orcaSessionId === chatId)
  )
  return worktree ? { workspaceId: worktree.worktreeId } : null
}

/** This host's one chat-names service. */
export function chatNamesServiceFor(runtime: OrcaRuntimeService): ChatNamesService {
  let service = services.get(runtime)
  if (!service) {
    service = new ChatNamesService(
      getAppEnvironment().getPath('userData'),
      () => readChatNames(runtime),
      (dir, op, value) => runtime.persistChatNames(dir, op, value),
      undefined,
      undefined,
      new ChatNamesSignIn()
    )
    services.set(runtime, service)
  }
  return service
}

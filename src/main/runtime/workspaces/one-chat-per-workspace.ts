// One chat per workspace. A chat is a native chat with a tab, or an agent running in a terminal.
// The rule only ever stops a new chat from being opened beside another: nothing open is closed.
import {
  ONE_CHAT_PER_BOT_HOME_MESSAGE,
  ONE_CHAT_PER_WORKSPACE_MESSAGE
} from '../../../shared/agent-session/lifecycle/one-chat-per-workspace-messages'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { isFloatingWorkspaceId } from '../../../shared/workspace/identity/floating-workspace-worktree'
import {
  folderWorkspaceKey,
  parseWorkspaceKey
} from '../../../shared/workspace/identity/workspace-scope'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { OrchestrationError } from '../orchestration/orchestration-error'
import { projectAgentConversationList } from '../agent-conversations/agent-conversation-list'
import type { OrcaRuntimeService } from '../orca-runtime'

/** What a launch being made must not count against itself. */
export type OneChatExceptions = { sessionId?: string; paneKey?: string }

async function workspaceIdOf(runtime: OrcaRuntimeService, selector: string): Promise<string> {
  return (await runtime.showTerminalWorkspaceLaunchScope(selector)).id
}

/** False when this host cannot list its agents: that must not stop work from starting, and the
 *  chat records' own check still holds for native chats. */
export async function workspaceHasChat(
  runtime: OrcaRuntimeService,
  workspaceId: string,
  except: OneChatExceptions = {}
): Promise<boolean> {
  try {
    await runtime.ensureStructuredAgentSessionHost()
    const host = getStructuredAgentSessionHost()
    const chatOpen = host?.deps.store
      .listRecords()
      .some(
        (record) =>
          record.sessionId !== except.sessionId &&
          record.location.workspaceId === workspaceId &&
          host.isSessionTabVisible(record.sessionId)
      )
    if (chatOpen) {
      return true
    }
    const listed = projectAgentConversationList(
      await runtime.getWorktreePs(10_000, true, false, workspaceId, { includeSidebarHidden: true }),
      { worktreeId: workspaceId }
    )
    return listed.agents.some(
      (agent) => agent.kind === 'terminal' && agent.paneKey !== except.paneKey
    )
  } catch (error) {
    console.warn('[one-chat] could not check the workspace for a chat', error)
    return false
  }
}

function refusal(workspaceId: string): Error {
  return new Error(
    parseWorkspaceKey(workspaceId)?.type === 'folder'
      ? ONE_CHAT_PER_BOT_HOME_MESSAGE
      : ONE_CHAT_PER_WORKSPACE_MESSAGE
  )
}

/** For callers whose tab is already bound to this workspace, so it cannot be moved elsewhere. */
export async function assertWorkspaceTakesChat(
  runtime: OrcaRuntimeService,
  selector: string,
  except: OneChatExceptions = {}
): Promise<void> {
  const workspaceId = await workspaceIdOf(runtime, selector)
  if (
    !isFloatingWorkspaceId(workspaceId) &&
    (await workspaceHasChat(runtime, workspaceId, except))
  ) {
    throw refusal(workspaceId)
  }
}

/** The workspace a new chat asked for here opens in: this one while it has none, else a new
 *  workspace of the same plain-folder project, which works in the same folder. Elsewhere a new
 *  workspace would be a different checkout or lose a bot's identity, so the launch is refused. */
export async function workspaceForNewChatIn(
  runtime: OrcaRuntimeService,
  workspaceId: string,
  name = 'New chat'
): Promise<string> {
  if (isFloatingWorkspaceId(workspaceId) || !(await workspaceHasChat(runtime, workspaceId))) {
    return workspaceId
  }
  const separator = workspaceId.indexOf('::')
  if (separator === -1) {
    throw refusal(workspaceId)
  }
  const repoSelector = `id:${workspaceId.slice(0, separator)}`
  if (!isFolderRepo(await runtime.showRepo(repoSelector))) {
    throw refusal(workspaceId)
  }
  const created = await runtime.createManagedWorktree({
    repoSelector,
    name,
    setupDecision: 'skip'
  })
  return created.worktree.id
}

/** The same, for a workspace named by a selector. */
export async function workspaceForNewChat(
  runtime: OrcaRuntimeService,
  selector: string,
  name?: string
): Promise<string> {
  return workspaceForNewChatIn(runtime, await workspaceIdOf(runtime, selector), name)
}

/** A new agent in a terminal the caller places here; resuming one is not a new chat. */
export async function assertWorkspaceTakesAgentTerminal(
  runtime: OrcaRuntimeService,
  selector: string | undefined,
  terminal: { launchAgent?: unknown; agent?: unknown; resumeProviderSession?: unknown }
): Promise<void> {
  if (selector && (terminal.launchAgent || terminal.agent) && !terminal.resumeProviderSession) {
    await assertWorkspaceTakesChat(runtime, selector)
  }
}

/** A bot's Home holds one chat, so mail may only start a new one while it has none. */
export async function assertBotTakesNewChat(
  runtime: OrcaRuntimeService,
  folderWorkspaceId: string
): Promise<void> {
  if (await workspaceHasChat(runtime, folderWorkspaceKey(folderWorkspaceId))) {
    throw new OrchestrationError(
      'bot_chat_new_refused',
      'Orca keeps one chat per workspace, and this bot already has its chat. Send without --chat new and it lands in the Home Chat.'
    )
  }
}

/** Whose tab list a terminal being created goes in; refuses a new agent beside a chat first. */
export async function newTerminalListHolder(
  runtime: OrcaRuntimeService,
  terminal: Parameters<typeof assertWorkspaceTakesAgentTerminal>[2] & { worktree?: string },
  callerScope: Parameters<OrcaRuntimeService['tabListHolderOf']>[1]
): ReturnType<OrcaRuntimeService['tabListHolderOf']> {
  await assertWorkspaceTakesAgentTerminal(runtime, terminal.worktree, terminal)
  return runtime.tabListHolderOf(terminal.worktree, callerScope)
}

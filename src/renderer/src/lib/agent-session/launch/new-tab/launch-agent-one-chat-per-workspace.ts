// One chat per workspace: asking for another chat opens a new workspace of the same folder project.
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { translate } from '@/i18n/i18n'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { refuseAgentTabLaunch } from './launch-agent-tab-refusal'
import type { LaunchAgentInNewTabArgs } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-args'
import {
  deferredAgentTabLaunch,
  type AgentTabLaunchOutcome
} from './launch-agent-in-new-tab-host-agents'
import { resolveTabAgentFromSignals } from '../../../../../../shared/agent-status/identity/tab-agent-from-signals'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../../shared/workspace/identity/floating-workspace-id'

/** A native chat tab, or a terminal tab the tab bar would show an agent on. */
export function workspaceHasChatTab(
  state: {
    unifiedTabsByWorktree: Record<string, readonly { contentType: string }[] | undefined>
    tabsByWorktree: Record<
      string,
      | readonly Pick<
          NonNullable<AppState['tabsByWorktree'][string]>[number],
          'id' | 'title' | 'defaultTitle' | 'launchAgent'
        >[]
      | undefined
    >
    agentStatusByPaneKey: AppState['agentStatusByPaneKey']
  },
  worktreeId: string
): boolean {
  if (
    (state.unifiedTabsByWorktree[worktreeId] ?? []).some(
      (tab) => tab.contentType === 'agent-session'
    )
  ) {
    return true
  }
  return (state.tabsByWorktree[worktreeId] ?? []).some(
    (tab) =>
      !state.agentStatusByPaneKey.keysForTab(tab.id).next().done ||
      // Its launch or its title, for an agent that has not reported yet.
      resolveTabAgentFromSignals({
        hasObservedAgentSignal: false,
        isRemote: false,
        title: tab.title,
        defaultTitle: tab.defaultTitle,
        hookAgent: null,
        siblingHookAgent: null,
        focusedCompletedHookAgent: null,
        siblingCompletedHookAgent: null,
        processAgent: null,
        processShellForeground: false,
        sleepingSessionAgent: null,
        launchAgent: tab.launchAgent
      }) !== null
  )
}

/** Only a plain-folder project's new workspace works in the same folder. */
function folderRepoIdOf(state: AppState, worktreeId: string): string | null {
  const separator = worktreeId.indexOf('::')
  if (separator === -1) {
    return null
  }
  const repoId = worktreeId.slice(0, separator)
  const repo = state.repos.find((candidate) => candidate.id === repoId)
  return repo && isFolderRepo(repo) ? repoId : null
}

/** A new request for a second chat opens in a workspace of its own; undefined leaves the launch as
 *  it is. A launch already planned for a workspace keeps it. */
export function launchInOwnWorkspaceIfTaken(
  args: LaunchAgentInNewTabArgs,
  relaunch: (args: LaunchAgentInNewTabArgs, notifyFailure: boolean) => AgentTabLaunchOutcome,
  notifyFailure: boolean,
  notify: () => void
): AgentTabLaunchOutcome | undefined {
  if (
    args.requestId === undefined ||
    args.worktreeId === FLOATING_TERMINAL_WORKTREE_ID ||
    !workspaceHasChatTab(useAppStore.getState(), args.worktreeId)
  ) {
    return undefined
  }
  return launchAgentInOwnWorkspace(args, relaunch, notifyFailure, notify)
}

/** The same launch, in a workspace made for it. */
function launchAgentInOwnWorkspace(
  args: LaunchAgentInNewTabArgs,
  relaunch: (args: LaunchAgentInNewTabArgs, notifyFailure: boolean) => AgentTabLaunchOutcome,
  notifyFailure: boolean,
  notify: () => void
): AgentTabLaunchOutcome {
  const state = useAppStore.getState()
  const repoId = folderRepoIdOf(state, args.worktreeId)
  if (!repoId) {
    const message = translate(
      'auto.lib.agent.session.launch.new.tab.one.chat.per.workspace.full',
      'This workspace already has a chat, and Orca keeps one chat per workspace. Start a new workspace for another chat.'
    )
    return refuseAgentTabLaunch(args, message, () => toast.error(message), notifyFailure)
  }
  args.focusIntent?.cancel()
  const opened = state
    .createWorktree(repoId, 'New chat', undefined, 'skip')
    .then(({ worktree }) => {
      // Launch before showing the workspace: showing an empty one opens its own default chat.
      const next: LaunchAgentInNewTabArgs = {
        ...args,
        worktreeId: worktree.id,
        groupId: undefined,
        focusIntent: undefined,
        beforeSurfaceOpen: undefined,
        // A plan made for the old workspace does not carry over.
        agentSessionLaunchPlan: undefined,
        requestId: createNonSecureContextUuid()
      }
      const result = relaunch(next, notifyFailure)
      if (args.activate !== false) {
        activateAndRevealWorktree(worktree.id)
      }
      return result
    })
  return deferredAgentTabLaunch(opened, args, notifyFailure ? notify : undefined)
}

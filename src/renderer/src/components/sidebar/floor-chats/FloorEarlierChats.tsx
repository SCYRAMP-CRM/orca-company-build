import React, { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/ui/button'
import { useAiVaultOriginalPaneActions } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-original-pane-actions'
import { useAiVaultSessionLaunchActions } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-launch-actions'
import { useAiVaultPanelSessionResume } from '@/components/right-sidebar/ai-vault/session-actions/use-ai-vault-panel-session-resume'
import { useAiVaultResumeCatalogs } from '@/components/right-sidebar/ai-vault/session-actions/use-ai-vault-resume-catalogs'
import { useAiVaultSessionDisplayTitle } from '@/components/right-sidebar/ai-vault/session-list/use-ai-vault-session-display-title'
import { resolveAiVaultHostScopeDefaults } from '@/components/right-sidebar/ai-vault/scope/ai-vault-host-scope'
import { ago } from '@/components/sidebar/other-computers/OtherComputerChatRow'
import { useTranslate } from '@/i18n/use-translate'
import { getAiVaultResumeWorkspaceExecutionHostId } from '@/lib/agent-session/resume/history/ai-vault-resume-target'
import { useAppStore } from '@/store'
import { useRepos } from '@/store/repos/use-repository-catalog'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { AiVaultSession } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { FloorChatRow } from './FloorChatRow'
import { earlierFloorSessions, floorScopePaths } from './floor-chats-model'
import { useFloorHistory } from './use-floor-history'

const FIRST_LIMIT = 50
const MAX_LIMIT = 2000

/** The Floor's closed, archived and finished worker chats. Mounted only while "Earlier" is open, so a closed
 *  list costs nothing. Listing and reopening are the session History panel's own, so nobody sees or opens
 *  more here than there. */
export function FloorEarlierChats({
  repo,
  workspaces,
  deviceName
}: {
  repo: Repo
  workspaces: readonly Worktree[]
  deviceName: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const repos = useRepos()
  const allWorktrees = useAllWorktrees()
  const resumeTargetState = useAppStore(
    useShallow((state) => ({
      projects: state.projects,
      settings: state.settings,
      folderWorkspaces: selectFolderWorkspaces(state),
      projectGroups: state.projectGroups,
      repos: state.repos,
      worktreesByRepo: selectWorktreesByRepo(state)
    }))
  )
  const agentCmdOverrides = useAppStore((s) => s.settings?.agentCmdOverrides)
  // A chat with no workspace of its own resumes in the Floor's main one, never in another Floor's.
  const home = workspaces.find((workspace) => workspace.isMainWorktree) ?? workspaces[0] ?? null
  const homeId = home?.id ?? null
  const executionHostScope = resolveAiVaultHostScopeDefaults(
    getAiVaultResumeWorkspaceExecutionHostId(resumeTargetState, homeId),
    homeId
  ).defaultExecutionHostScope
  useAiVaultResumeCatalogs(executionHostScope)

  const [limit, setLimit] = useState(FIRST_LIMIT)
  const history = useFloorHistory(
    floorScopePaths(repo, workspaces, allWorktrees),
    executionHostScope,
    limit
  )
  const sessions = history.result?.sessions ?? []

  const panes = useAiVaultOriginalPaneActions()
  const { getSessionWorktreeInfo, getSessionResumeState } = useAiVaultPanelSessionResume({
    sessions,
    repos,
    allWorktrees,
    workspaceId: homeId,
    resumeTargetState
  })
  const { handleResume } = useAiVaultSessionLaunchActions({
    activeWorktree: home,
    activeWorktreeId: homeId,
    targetState: resumeTargetState,
    agentCmdOverrides
  })

  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id))
  const rows = earlierFloorSessions(sessions, {
    belongs: (session) => workspaceIds.has(getSessionWorktreeInfo(session)?.worktreeId ?? ''),
    isOpen: (session) =>
      panes.isStructuredSessionOpen(session) || panes.getOriginalPaneTarget(session) !== null
  })
  const open = (session: AiVaultSession): void =>
    handleResume(
      session,
      session.structuredSession
        ? undefined
        : (getSessionResumeState(session).worktreeId ?? undefined)
    )

  return (
    <div data-floor-earlier-list="">
      {rows.map((session) => (
        <EarlierChat
          key={`${session.executionHostId}:${session.id}`}
          session={session}
          workspaceName={getSessionWorktreeInfo(session)?.label ?? null}
          deviceName={deviceName}
          onOpen={() => open(session)}
        />
      ))}
      {history.error ? (
        <p role="alert" className="py-1 pl-5 text-[11px] text-destructive">
          {history.error}{' '}
          <Button type="button" variant="link" size="xs" onClick={history.reload}>
            {t('sidebar.floorChats.retry', 'Try again')}
          </Button>
        </p>
      ) : history.loading && rows.length === 0 ? (
        <p role="status" className="py-1 pl-5 text-[11px] text-worktree-sidebar-foreground/60">
          {t('sidebar.floorChats.loading', 'Looking for earlier chats…')}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-1 pl-5 text-[11px] text-worktree-sidebar-foreground/60">
          {t('sidebar.floorChats.none', 'No earlier chats.')}
        </p>
      ) : null}
      {sessions.length >= limit && limit < MAX_LIMIT ? (
        <Button
          type="button"
          variant="ghost-muted"
          size="xs"
          className="ml-3"
          disabled={history.loading}
          onClick={() => setLimit(Math.min(limit * 4, MAX_LIMIT))}
        >
          {t('sidebar.floorChats.more', 'Show older chats')}
        </Button>
      ) : null}
    </div>
  )
}

function EarlierChat({
  session,
  workspaceName,
  deviceName,
  onOpen
}: {
  session: AiVaultSession
  workspaceName: string | null
  deviceName: string | null
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { title } = useAiVaultSessionDisplayTitle(session)
  const when = ago(session.updatedAt ?? session.modifiedAt, t)
  return (
    <FloorChatRow
      chatKey={session.sessionId}
      agent={session.agent}
      title={title}
      detail={workspaceName ? `${workspaceName} · ${when}` : when}
      deviceName={deviceName}
      onOpen={onOpen}
    />
  )
}

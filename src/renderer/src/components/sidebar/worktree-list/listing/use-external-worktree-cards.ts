import { useCallback, useMemo, useState } from 'react'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  getImportedWorktreesKeepHiddenError,
  keepImportedWorktreesHiddenCard,
  showImportedWorktreesCard,
  type ImportedWorktreeCardActionState
} from './imported-worktrees-card-actions'
import {
  buildImportedWorktreesCardCandidates,
  getExternalWorktreeNoticeFilterRepoIds
} from './imported-worktrees-card-candidates'
import { getHiddenExternalWorktrees as getHiddenImportedWorktrees } from '../../../../../../shared/worktree/visibility/external-worktree-inbox'
import {
  suppressNewExternalWorktreeInbox,
  type NewExternalWorktreesInboxActionState
} from './new-external-worktrees-inbox-actions'
import { buildNewExternalWorktreesInboxCandidates } from './new-external-worktrees-inbox-candidates'
import { selectDetectedWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

const getAppStoreState = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const EMPTY_IMPORTED_ACTION_STATE = new Map<string, ImportedWorktreeCardActionState>()
const EMPTY_INBOX_ACTION_STATE = new Map<string, NewExternalWorktreesInboxActionState>()
const EMPTY_FORCE_VISIBLE_REPO_IDS = new Set<string>()

export function useSidebarExternalWorktreeCards(args: {
  repos: readonly Repo[]
  visibleReposForRows: readonly Repo[]
  detectedWorktreesByRepo: AppState['detectedWorktreesByRepo']
  filterRepoIds: readonly string[]
}) {
  const { repos, visibleReposForRows, detectedWorktreesByRepo } = args
  const filterRepoIds = useMemo(
    () => getExternalWorktreeNoticeFilterRepoIds(args.filterRepoIds, repos),
    [args.filterRepoIds, repos]
  )
  const { updateRepo, fetchWorktrees } = getAppStoreState()
  const settings = useAppStore((s) => s.settings)
  const visibilityDefaultsByHost = useAppStore((s) => s.worktreeVisibilityDefaultsByHost)
  const [importedWorktreeCardActionState, setImportedWorktreeCardActionState] = useState<
    Map<string, ImportedWorktreeCardActionState>
  >(EMPTY_IMPORTED_ACTION_STATE)
  const [newExternalWorktreeInboxActionState, setNewExternalWorktreeInboxActionState] =
    useState<Map<string, NewExternalWorktreesInboxActionState>>(EMPTY_INBOX_ACTION_STATE)
  const [suppressExternalWorktreeInboxRepoId, setSuppressExternalWorktreeInboxRepoId] = useState<
    string | null
  >(null)

  const importedWorktreesByRepo = useMemo(() => {
    let forceVisibleRepoIds = EMPTY_FORCE_VISIBLE_REPO_IDS
    if (importedWorktreeCardActionState.size > 0) {
      let nextSet: Set<string> | undefined
      for (const [repoId, state] of importedWorktreeCardActionState) {
        if (state.forceVisible) {
          if (!nextSet) {
            nextSet = new Set()
          }
          nextSet.add(repoId)
        }
      }
      if (nextSet) {
        forceVisibleRepoIds = nextSet
      }
    }
    return buildImportedWorktreesCardCandidates({
      repos: visibleReposForRows,
      detectedWorktreesByRepo,
      filterRepoIds,
      forceVisibleRepoIds,
      settings,
      visibilityDefaultsByHost
    })
  }, [
    detectedWorktreesByRepo,
    filterRepoIds,
    importedWorktreeCardActionState,
    settings,
    visibilityDefaultsByHost,
    visibleReposForRows
  ])
  const newExternalWorktreesInboxByRepo = useMemo(
    () =>
      buildNewExternalWorktreesInboxCandidates({
        repos: visibleReposForRows,
        detectedWorktreesByRepo,
        filterRepoIds,
        settings,
        visibilityDefaultsByHost
      }),
    [
      detectedWorktreesByRepo,
      filterRepoIds,
      settings,
      visibilityDefaultsByHost,
      visibleReposForRows
    ]
  )

  const setImportedWorktreeCardState = useCallback(
    (floorId: string, state: ImportedWorktreeCardActionState | null) => {
      setImportedWorktreeCardActionState((previous) => {
        const next = new Map(previous)
        if (state) {
          next.set(floorId, state)
        } else {
          next.delete(floorId)
        }
        return next
      })
    },
    []
  )

  const handleShowImportedWorktrees = useCallback(
    async (floorId: string) => {
      await showImportedWorktreesCard({
        projectId: floorId,
        forceVisible: importedWorktreeCardActionState.get(floorId)?.forceVisible === true,
        updateRepo,
        fetchWorktrees,
        setCardState: setImportedWorktreeCardState
      })
    },
    [fetchWorktrees, importedWorktreeCardActionState, setImportedWorktreeCardState, updateRepo]
  )

  const handleKeepImportedWorktreesHidden = useCallback(
    async (floorId: string) => {
      const repo = repos.find((candidate) => candidate.id === floorId)
      let detected = detectedWorktreesByRepo[floorId]
      // Why: baseline seeding needs authoritative hidden paths, so don't dismiss on a stale snapshot.
      if (detected?.authoritative !== true) {
        const refreshed = await fetchWorktrees(floorId, { requireAuthoritative: true })
        if (!refreshed) {
          setImportedWorktreeCardState(floorId, {
            pending: false,
            error: getImportedWorktreesKeepHiddenError()
          })
          return
        }
        detected = selectDetectedWorktreesByRepo(useAppStore.getState())[floorId]
      }
      if (detected?.authoritative !== true) {
        setImportedWorktreeCardState(floorId, {
          pending: false,
          error: getImportedWorktreesKeepHiddenError()
        })
        return
      }
      await keepImportedWorktreesHiddenCard({
        projectId: floorId,
        updateRepo,
        setCardState: setImportedWorktreeCardState,
        hiddenWorktreePaths: getHiddenImportedWorktrees(detected).map((worktree) => worktree.path),
        existingBaselinePaths: repo?.externalWorktreeInboxBaselinePaths
      })
    },
    [detectedWorktreesByRepo, fetchWorktrees, repos, setImportedWorktreeCardState, updateRepo]
  )

  const setNewExternalWorktreeInboxState = useCallback(
    (floorId: string, state: NewExternalWorktreesInboxActionState | null) => {
      setNewExternalWorktreeInboxActionState((previous) => {
        const next = new Map(previous)
        if (state) {
          next.set(floorId, state)
        } else {
          next.delete(floorId)
        }
        return next
      })
    },
    []
  )

  const handleOpenSuppressExternalWorktreeInbox = useCallback((floorId: string) => {
    setSuppressExternalWorktreeInboxRepoId(floorId)
  }, [])

  const handleConfirmSuppressExternalWorktreeInbox = useCallback(async () => {
    if (!suppressExternalWorktreeInboxRepoId) {
      return
    }
    const floorId = suppressExternalWorktreeInboxRepoId
    const repo = repos.find((candidate) => candidate.id === floorId)
    if (!repo) {
      setSuppressExternalWorktreeInboxRepoId(null)
      return
    }
    const inboxWorktrees = newExternalWorktreesInboxByRepo.get(floorId)?.inboxWorktrees ?? []
    const suppressed = await suppressNewExternalWorktreeInbox({
      projectId: floorId,
      repo,
      worktreePaths: inboxWorktrees.map((worktree) => worktree.path),
      updateRepo,
      setInboxState: setNewExternalWorktreeInboxState
    })
    if (suppressed) {
      setSuppressExternalWorktreeInboxRepoId(null)
    }
  }, [
    newExternalWorktreesInboxByRepo,
    repos,
    setNewExternalWorktreeInboxState,
    suppressExternalWorktreeInboxRepoId,
    updateRepo
  ])

  return {
    importedWorktreeCardActionState,
    newExternalWorktreeInboxActionState,
    importedWorktreesByRepo,
    newExternalWorktreesInboxByRepo,
    suppressExternalWorktreeInboxRepoId,
    setSuppressExternalWorktreeInboxRepoId,
    handleShowImportedWorktrees,
    handleKeepImportedWorktreesHidden,
    handleOpenSuppressExternalWorktreeInbox,
    handleConfirmSuppressExternalWorktreeInbox
  }
}

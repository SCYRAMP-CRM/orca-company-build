import type { ComposerModel } from '../composer-model'
import type { ComposerInitialTargetModel } from './initial-target-model'

type ComposerInitialTargetStateInput = Pick<
  ComposerModel,
  | 'actionableHostIds'
  | 'activeWorkspaceExecutionHostId'
  | 'defaultWorktreeHostId'
  | 'eligibleRepos'
  | 'decisions'
  | 'initialProjectGroupId'
  | 'initialRepoId'
  | 'initialTaskSourceContext'
  | 'initialWorkspaceTarget'
  | 'initialWorkspaceStatus'
  | 'newWorkspaceDraft'
  | 'persistDraft'
  | 'projectGroups'
  | 'projectHostSetups'
  | 'projects'
  | 'repoIdOverride'
  | 'seedActiveRepoId'
  | 'workspaceHostScope'
  | 'workspaceStatuses'
>

import { useEffect, useMemo, useRef, useState } from 'react'
import { isWorkspaceStatusId } from '../../../../../shared/workspace/status/workspace-statuses'
import { resolveWorkspaceCreationTarget } from '@/lib/workspace/creation/project-host-workspace-target'
import { findActionableFolderFloorGroup } from '@/lib/workspace/creation/new-workspace-project-options'
import type { FloorGroup } from '../../../../../shared/project/groups/project-group-types'

export function useComposerInitialTargetState(input: ComposerInitialTargetStateInput) {
  const {
    actionableHostIds,
    activeWorkspaceExecutionHostId,
    defaultWorktreeHostId,
    decisions,
    eligibleRepos,
    initialProjectGroupId,
    initialRepoId,
    initialTaskSourceContext,
    initialWorkspaceTarget,
    initialWorkspaceStatus,
    newWorkspaceDraft,
    persistDraft,
    projectGroups,
    projectHostSetups,
    projects,
    repoIdOverride,
    seedActiveRepoId,
    workspaceHostScope,
    workspaceStatuses
  } = input
  const { resolveInitialWorkspaceRunSeed } = decisions

  const draftRepoId = persistDraft ? (newWorkspaceDraft?.repoId ?? null) : null

  const draftFloorId = persistDraft ? (newWorkspaceDraft?.projectId ?? null) : null

  const draftFloorGroupId = persistDraft ? (newWorkspaceDraft?.projectGroupId ?? null) : null

  const draftHostId = persistDraft ? (newWorkspaceDraft?.hostId ?? null) : null

  const draftFloorHostSetupId = persistDraft
    ? (newWorkspaceDraft?.projectHostSetupId ?? null)
    : null

  const initialRunSeed = resolveInitialWorkspaceRunSeed({
    draftProjectId: draftFloorId,
    draftHostId,
    draftProjectHostSetupId: draftFloorHostSetupId,
    initialWorkspaceTarget,
    initialTaskSourceContext
  })

  const resolvedInitialWorkspaceStatus = useMemo(
    () =>
      initialWorkspaceStatus && isWorkspaceStatusId(initialWorkspaceStatus, workspaceStatuses)
        ? initialWorkspaceStatus
        : undefined,
    [initialWorkspaceStatus, workspaceStatuses]
  )

  const resolvedInitialWorkspaceTarget = resolveWorkspaceCreationTarget({
    eligibleRepos,
    projects,
    projectHostSetups,
    draftRepoId,
    initialRepoId,
    activeRepoId: seedActiveRepoId,
    projectId: initialRunSeed.projectId,
    hostId: initialRunSeed.hostId,
    projectHostSetupId: initialRunSeed.projectHostSetupId,
    floorHostSetupHostId: initialWorkspaceTarget ? initialRunSeed.hostId : null,
    focusedHostScope: workspaceHostScope,
    preferredHostId: defaultWorktreeHostId,
    activeHostId: activeWorkspaceExecutionHostId,
    actionableHostIds
  })

  const resolvedInitialRepoId =
    resolvedInitialWorkspaceTarget.status === 'ready'
      ? resolvedInitialWorkspaceTarget.target.repoId
      : initialWorkspaceTarget
        ? (draftRepoId ?? initialRepoId ?? '')
        : ''

  const [pendingInitialWorkspaceTarget, setPendingInitialWorkspaceTarget] = useState<
    ComposerInitialTargetModel['initialRunSeed'] | null
  >(
    initialWorkspaceTarget && resolvedInitialWorkspaceTarget.status === 'unavailable'
      ? initialRunSeed
      : null
  )

  const [internalRepoId, setInternalRepoId] = useState<string>(resolvedInitialRepoId)

  const [selectedFloorHostSetupOverrideId, setSelectedFloorHostSetupOverrideId] = useState<
    string | null
  >(
    resolvedInitialWorkspaceTarget.status === 'ready'
      ? resolvedInitialWorkspaceTarget.target.projectHostSetupId
      : null
  )

  const [selectedFloorHostSetupOverrideHostId, setSelectedFloorHostSetupOverrideHostId] = useState(
    resolvedInitialWorkspaceTarget.status === 'ready'
      ? resolvedInitialWorkspaceTarget.target.hostId
      : null
  )

  const initialFolderFloorGroupId = initialProjectGroupId ?? draftFloorGroupId

  const initialFolderFloorGroup = findActionableFolderFloorGroup({
    projectGroups,
    groupId: initialFolderFloorGroupId,
    actionableHostIds
  })

  const [selectedFloorGroupId, setSelectedFloorGroupId] = useState<string | null>(
    initialFolderFloorGroup?.id ?? null
  )

  const initialFloorGroupAppliedRef = useRef(Boolean(initialFolderFloorGroup))

  const userSelectedHostRef = useRef(
    Boolean(initialWorkspaceTarget?.hostId || initialWorkspaceTarget?.projectHostSetupId)
  )

  const [floorError, setFloorError] = useState<string | null>(null)

  const repoId = repoIdOverride ?? internalRepoId

  const selectedFloorGroup = useMemo<FloorGroup | null>(
    () =>
      findActionableFolderFloorGroup({
        projectGroups,
        groupId: selectedFloorGroupId,
        actionableHostIds
      }),
    [actionableHostIds, projectGroups, selectedFloorGroupId]
  )

  if (selectedFloorGroupId && !selectedFloorGroup) {
    setSelectedFloorGroupId(null)
  }

  useEffect(() => {
    if (selectedFloorGroupId || !initialFolderFloorGroupId || initialFloorGroupAppliedRef.current) {
      return
    }
    const nextGroup = findActionableFolderFloorGroup({
      projectGroups,
      groupId: initialFolderFloorGroupId,
      actionableHostIds
    })
    if (nextGroup) {
      initialFloorGroupAppliedRef.current = true
      setSelectedFloorGroupId(nextGroup.id)
    }
  }, [actionableHostIds, initialFolderFloorGroupId, projectGroups, selectedFloorGroupId])

  return {
    draftRepoId,
    draftProjectId: draftFloorId,
    draftProjectGroupId: draftFloorGroupId,
    draftHostId,
    draftProjectHostSetupId: draftFloorHostSetupId,
    initialRunSeed,
    pendingInitialWorkspaceTarget,
    setPendingInitialWorkspaceTarget,
    resolvedInitialWorkspaceStatus,
    resolvedInitialWorkspaceTarget,
    resolvedInitialRepoId,
    internalRepoId,
    setInternalRepoId,
    selectedProjectHostSetupOverrideId: selectedFloorHostSetupOverrideId,
    setSelectedProjectHostSetupOverrideId: setSelectedFloorHostSetupOverrideId,
    selectedProjectHostSetupOverrideHostId: selectedFloorHostSetupOverrideHostId,
    setSelectedProjectHostSetupOverrideHostId: setSelectedFloorHostSetupOverrideHostId,
    initialFolderProjectGroupId: initialFolderFloorGroupId,
    initialFolderProjectGroup: initialFolderFloorGroup,
    selectedProjectGroupId: selectedFloorGroupId,
    setSelectedProjectGroupId: setSelectedFloorGroupId,
    initialProjectGroupAppliedRef: initialFloorGroupAppliedRef,
    userSelectedHostRef,
    projectError: floorError,
    setProjectError: setFloorError,
    repoId,
    selectedProjectGroup: selectedFloorGroup
  }
}

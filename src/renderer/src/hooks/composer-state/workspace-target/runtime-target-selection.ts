import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import {
  useComposerFloorHostSetupOptions,
  useNewWorkspaceCreateTargetOptions
} from './use-composer-project-options'
import { useEffect, useMemo, useRef } from 'react'
import '@/components/sidebar/workspace-creation/folder/folder-workspace-source-repos'
import { getFolderSourceRepos } from '../../../../../shared/folder-workspaces/folder-workspace-source-repos'
// oxfmt-ignore
import { parseExecutionHostId, getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { getSelectedRepoSshGate } from '@/lib/workspace/creation/new-workspace-ssh-gate'
import { selectRepoSshGateInput } from '@/lib/workspace/catalog/repo-ssh-connection'
import { useFolderWorkspaceComposerPathStatus } from '@/components/sidebar/workspace-creation/folder/folder-workspace-composer-path-status'
import { useDetectedAgents } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { resolveWorkspaceCreationTarget } from '@/lib/workspace/creation/project-host-workspace-target'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import { CLIENT_PLATFORM } from '@/lib/workspace/creation/new-workspace'
import { getLocalRepoFloorExecutionRuntimeContext } from '@/runtime/hosts/preflight/local-preflight-context'
// oxfmt-ignore
import { resolveExecutionHostAgentStartupShell, resolveRepoExecutionHostPlatform } from '@/runtime/hosts/platform/execution-host-facts'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStore } from '@/store/index'
import { repoIsRemote } from '../../../../../shared/agent-launch/startup/agent-launch-remote'
import { getRuntimeEnvironmentIdForRepo } from '@/lib/workspace/ownership/repo-runtime-owner'
import { useEphemeralVmRecipeOptions } from '@/hooks/composer-state/workspace-target/useEphemeralVmRecipeOptions'
import { selectFloorFirstReason } from './runtime-target-selection-copy'
import type { ComposerRuntimeTargetSelectionInput } from '../composer-target-input-contracts'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { ExecutionHostPlatformFact } from '@/runtime/hosts/platform/execution-host-platform-fact'

export function useComposerRuntimeTargetSelection(input: ComposerRuntimeTargetSelectionInput) {
  const {
    actionableHostIds,
    activeRepoId,
    defaultWorktreeHostId,
    eligibleRepos,
    hostOptions,
    initialEphemeralVmRecipeId,
    pendingInitialWorkspaceTarget,
    projectGroups,
    projectHostSetups,
    projects,
    repoId: requestedRepoId,
    repos,
    selectedProjectGroup,
    selectedProjectHostSetupOverrideId,
    selectedProjectHostSetupOverrideHostId,
    settings,
    sshConnectionStates,
    workspaceHostScope,
    worktreesByRepo
  } = input

  const isFloorGroupTarget = selectedProjectGroup !== null

  const folderSourceRepos = useMemo(
    () => getFolderSourceRepos(repos, projectGroups, selectedProjectGroup),
    [projectGroups, repos, selectedProjectGroup]
  )

  const parsedFolderTargetHost = parseExecutionHostId(selectedProjectGroup?.executionHostId)

  const folderTargetRuntimeEnvironmentId =
    parsedFolderTargetHost?.kind === 'runtime' ? parsedFolderTargetHost.environmentId : null

  const folderTargetConnectionId =
    parsedFolderTargetHost?.kind === 'runtime' ? null : (selectedProjectGroup?.connectionId ?? null)

  const folderTargetIsRemote =
    folderTargetConnectionId !== null || folderTargetRuntimeEnvironmentId !== null

  const folderTargetAgentDetectionTarget = folderTargetRuntimeEnvironmentId
    ? { kind: 'runtime' as const, environmentId: folderTargetRuntimeEnvironmentId }
    : folderTargetConnectionId
      ? { kind: 'ssh' as const, connectionId: folderTargetConnectionId }
      : selectedProjectGroup
        ? { kind: 'local' as const }
        : undefined

  const folderTargetSshState = folderTargetConnectionId
    ? (sshConnectionStates.get(folderTargetConnectionId) ?? null)
    : null

  const {
    selectedRepoSshStatus: folderTargetSshStatus,
    selectedRepoRequiresConnection: folderTargetRequiresConnection,
    selectedRepoConnectInProgress: folderTargetConnectInProgress
  } = getSelectedRepoSshGate({
    connectionId: folderTargetConnectionId,
    status: folderTargetSshState?.status ?? null
  })

  const { pathStatusBlocksCreate: folderPathStatusBlocksCreate, pathStatusProjectError } =
    useFolderWorkspaceComposerPathStatus(
      selectedProjectGroup,
      true,
      folderTargetRuntimeEnvironmentId
    )

  const { detectedIds: folderDetectedIds } = useDetectedAgents(folderTargetAgentDetectionTarget)

  const folderDetectedAgentIds = useMemo<Set<TuiAgent> | null>(
    () => (folderDetectedIds ? new Set(folderDetectedIds) : null),
    [folderDetectedIds]
  )

  const selectedWorkspaceTarget = useMemo(
    () =>
      resolveWorkspaceCreationTarget({
        eligibleRepos,
        projects,
        projectHostSetups,
        draftRepoId: requestedRepoId,
        projectId: pendingInitialWorkspaceTarget?.projectId,
        hostId: pendingInitialWorkspaceTarget?.hostId,
        projectHostSetupId:
          pendingInitialWorkspaceTarget?.projectHostSetupId ?? selectedProjectHostSetupOverrideId,
        floorHostSetupHostId:
          pendingInitialWorkspaceTarget?.hostId ??
          (selectedProjectHostSetupOverrideId ? selectedProjectHostSetupOverrideHostId : null),
        focusedHostScope: workspaceHostScope,
        // Retarget to default host only while unseeded; an already-chosen repo/override stays stable.
        preferredHostId: requestedRepoId ? null : defaultWorktreeHostId,
        actionableHostIds
      }),
    [
      actionableHostIds,
      defaultWorktreeHostId,
      eligibleRepos,
      pendingInitialWorkspaceTarget,
      projectHostSetups,
      projects,
      requestedRepoId,
      selectedProjectHostSetupOverrideId,
      selectedProjectHostSetupOverrideHostId,
      workspaceHostScope
    ]
  )

  const resolvedRepoId =
    !isFloorGroupTarget &&
    pendingInitialWorkspaceTarget &&
    selectedWorkspaceTarget.status === 'ready'
      ? selectedWorkspaceTarget.target.repoId
      : requestedRepoId

  const selectedRepo = isFloorGroupTarget
    ? eligibleRepos.find((repo) => repo.id === resolvedRepoId)
    : selectedWorkspaceTarget.status === 'ready' &&
        selectedWorkspaceTarget.target.repoId === resolvedRepoId
      ? selectedWorkspaceTarget.target.repo
      : undefined

  const selectedRepoIsGit = selectedRepo ? isGitRepoKind(selectedRepo) : false

  const selectedRepoExecutionHostId = selectedRepo ? getRepoExecutionHostId(selectedRepo) : null

  const selectedRepoHookContextKey = selectedRepo
    ? JSON.stringify([selectedRepoExecutionHostId ?? 'local', resolvedRepoId])
    : null

  const sshStateByEnvironment = useAppStore((s) => s.sshStateByEnvironment)
  const runtimeStatusByEnvironmentId = useRuntimeStatusByEnvironmentId()
  // Quote for the repo execution host’s OS, not the client’s (#22204).
  const selectedRepoAgentLaunchFact = useMemo((): ExecutionHostPlatformFact => {
    if (!selectedRepo) {
      return { kind: 'withheld', reason: selectFloorFirstReason(), recovery: 'refreshProjects' }
    }
    return resolveRepoExecutionHostPlatform(
      { sshConnectionStates, sshStateByEnvironment },
      runtimeStatusByEnvironmentId,
      selectedRepo,
      () =>
        getLocalRepoFloorExecutionRuntimeContext(
          {
            activeRepoId,
            activeWorktreeId: null,
            projects,
            repos,
            settings,
            worktreesByRepo
          },
          selectedRepo.id,
          CLIENT_PLATFORM
        )
    )
  }, [
    activeRepoId,
    projects,
    repos,
    runtimeStatusByEnvironmentId,
    selectedRepo,
    settings,
    sshConnectionStates,
    sshStateByEnvironment,
    worktreesByRepo
  ])

  // SSH deploys the shim as orca; Linux’s local orca-ide rename must not affect remote commands.
  const selectedRepoIsRemote = selectedRepo ? repoIsRemote(selectedRepo) : false

  const selectedRepoStartupShell = resolveExecutionHostAgentStartupShell(
    selectedRepoAgentLaunchFact,
    settings?.terminalWindowsShell
  )

  const selectedRepoFloorId =
    selectedWorkspaceTarget.status === 'ready' ? selectedWorkspaceTarget.target.projectId : null

  const selectedFloorId = selectedProjectGroup
    ? `project-group:${selectedProjectGroup.id}`
    : selectedRepoFloorId

  const selectedFloorHostSetupId =
    !selectedProjectGroup && selectedWorkspaceTarget.status === 'ready'
      ? selectedWorkspaceTarget.target.projectHostSetupId
      : null

  const floorHostSetupOptions = useComposerFloorHostSetupOptions({
    projectId: selectedRepoFloorId,
    projectHostSetups,
    eligibleRepos,
    hosts: hostOptions,
    selectedSetup:
      selectedWorkspaceTarget.status === 'ready' ? selectedWorkspaceTarget.target : null,
    settings
  })

  const floorOptions = useNewWorkspaceCreateTargetOptions({
    projects,
    projectHostSetups,
    eligibleRepos,
    projectGroups,
    hosts: hostOptions,
    selectedRepoId: selectedRepo?.id,
    settings
  })

  // Why: probes and attachment uploads inspect the selected repo, even though creation defaults still follow host scope.
  const selectedRepoRuntimeEnvironmentId = settings
    ? getRuntimeEnvironmentIdForRepo(
        { repos: selectedRepo ? [selectedRepo] : [], settings },
        selectedRepo?.id ?? null
      )
    : null

  const selectedRepoTarget = useMemo(
    () => (selectedRepo ? ipcOrRuntimeTargetForHostId(getRepoExecutionHostId(selectedRepo)) : null),
    [selectedRepo]
  )

  // Key recipes by repo ID; updateRepo object replacement must not erase the user’s selection.
  const selectedRecipeRepoId = selectedRepo?.id ?? null

  const selectedRecipeRepoConnectionId = selectedRepo?.connectionId ?? null

  // Only probe enabled experiments or hidden features can raise setup errors.
  const ephemeralVmsEnabled = settings?.experimentalEphemeralVms === true

  const {
    recipes: ephemeralVmRecipes,
    selectedRecipeId: selectedEphemeralVmRecipeId,
    setSelectedRecipeId: setSelectedEphemeralVmRecipeId,
    error: ephemeralVmRecipeError
  } = useEphemeralVmRecipeOptions({
    enabled: ephemeralVmsEnabled,
    repoId: selectedRecipeRepoId,
    repoIsGit: selectedRepoIsGit,
    repoConnectionId: selectedRecipeRepoConnectionId,
    repoExecutionHostId: selectedRepo ? getRepoExecutionHostId(selectedRepo) : null,
    floorGroupTarget: isFloorGroupTarget,
    initialRecipeId: initialEphemeralVmRecipeId
  })

  // Why the shared gate: a paired server's own SSH target is read from that server (#25887).
  const selectedRepoSshGateInput = selectedRepo
    ? selectRepoSshGateInput(
        { sshConnectionStates, sshStateByEnvironment },
        runtimeStatusByEnvironmentId,
        selectedRepo
      )
    : null
  const selectedRepoConnectionId = selectedRepoSshGateInput?.connectionId ?? null
  const selectedRepoSshState = selectedRepoConnectionId
    ? (sshConnectionStates.get(selectedRepoConnectionId) ?? null)
    : null

  const { selectedRepoSshStatus, selectedRepoRequiresConnection, selectedRepoConnectInProgress } =
    getSelectedRepoSshGate({
      connectionId: selectedRepoConnectionId,
      status: selectedRepoSshGateInput?.status ?? null
    })

  const repoIdRef = useRef(resolvedRepoId)

  useEffect(() => {
    repoIdRef.current = resolvedRepoId
  }, [resolvedRepoId])

  return {
    isProjectGroupTarget: isFloorGroupTarget,
    folderSourceRepos,
    parsedFolderTargetHost,
    folderTargetRuntimeEnvironmentId,
    folderTargetConnectionId,
    folderTargetIsRemote,
    folderTargetAgentDetectionTarget,
    folderTargetSshState,
    folderTargetSshStatus,
    folderTargetRequiresConnection,
    folderTargetConnectInProgress,
    folderPathStatusBlocksCreate,
    pathStatusProjectError,
    folderDetectedIds,
    folderDetectedAgentIds,
    selectedWorkspaceTarget,
    resolvedRepoId,
    selectedRepo,
    selectedRepoIsGit,
    selectedRepoExecutionHostId,
    selectedRepoHookContextKey,
    selectedRepoAgentLaunchFact,
    selectedRepoIsRemote,
    selectedRepoStartupShell,
    selectedRepoProjectId: selectedRepoFloorId,
    selectedProjectId: selectedFloorId,
    selectedProjectHostSetupId: selectedFloorHostSetupId,
    projectHostSetupOptions: floorHostSetupOptions,
    projectOptions: floorOptions,
    selectedRepoRuntimeEnvironmentId,
    selectedRepoTarget,
    selectedRecipeRepoId,
    selectedRecipeRepoConnectionId,
    ephemeralVmsEnabled,
    ephemeralVmRecipes,
    selectedEphemeralVmRecipeId,
    setSelectedEphemeralVmRecipeId,
    ephemeralVmRecipeError,
    selectedRepoConnectionId,
    selectedRepoSshState,
    selectedRepoSshStatus,
    selectedRepoRequiresConnection,
    selectedRepoConnectInProgress,
    repoIdRef
  }
}

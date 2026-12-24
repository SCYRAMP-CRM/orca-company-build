import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import { parseWslUncPath } from '../../../../../shared/file-access/wsl-paths'
import { deriveGlobalWindowsRuntimeDefaultFromLegacySettings } from '../../../../../shared/execution-host/project-runtime-legacy-migration'
import { getWorkspaceRuntimePreference } from '../../../../../shared/execution-host/project-runtime-preference'
import { resolveFloorExecutionRuntime } from '../../../../../shared/execution-host/project-execution-runtime'
import type { FloorExecutionRuntimeResolution } from '../../../../../shared/execution-host/project-execution-runtime'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { floorMatchesRepo } from '../../../../../shared/project/project-repo-match'
import { getIndexedRepoMap, getIndexedReposById } from '@/store/repos/repository-catalog-index'
import { defaultScopeHost } from '../selection/default-creation-host'
import { getLocalFloorRuntimeWorkspace } from '../wsl/local-project-runtime-workspace'
import { getMultiRepoFolder, getMultiRepoFolderRuntime } from './local-folder-runtime-context'
import { getActiveWorkspaceOwnerTarget } from '../../../lib/workspace/ownership/resolved-worktree-execution-host'
import { getEnvironmentRuntimeContextKey } from '../observations/provider-runtime-context'
import { getRendererAppPlatform } from '../../../app-shell/platform/renderer-app-platform'
import {
  getFloorRuntimePreflightContext,
  getCachedLocalFloorRuntimeWslContext,
  getWslPreflightContext
} from './local-preflight-context-cache'
import type {
  LocalFloorRuntimeWslContext,
  LocalPreflightContext
} from './local-preflight-context-cache'
import './local-preflight-context-key'
import type { AppState } from '@/store/types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'

type LocalFloorRuntimeState = Pick<
  AppState,
  'activeRepoId' | 'activeWorktreeId' | 'projects' | 'repos' | 'settings' | 'worktreesByRepo'
> &
  Partial<Pick<AppState, 'folderWorkspaces' | 'projectGroups'>>

// Reuse fallback identities so WeakMap slice indexes hit instead of rebuilding on every read.
const EMPTY_REPOS: AppState['repos'] = []

/** Extracts a WSL distribution name from supported UNC path forms. */
export function getWslDistroFromPath(path?: string | null): string | null {
  return path ? (parseWslUncPath(path)?.distro ?? null) : null
}

export function getLocalFloorExecutionRuntimeContext(
  state: LocalFloorRuntimeState,
  worktreeId?: string | null,
  appPlatform: NodeJS.Platform = getRendererAppPlatform(),
  wslContext: LocalFloorRuntimeWslContext = {},
  resolvedTarget?: {
    worktree: Pick<Worktree, 'repoId' | 'projectId' | 'path' | 'hostId'>
    repo: Pick<Repo, 'id' | 'path' | 'connectionId' | 'executionHostId'>
  }
): FloorExecutionRuntimeResolution | undefined {
  if (appPlatform !== 'win32' || worktreeId === FLOATING_TERMINAL_WORKTREE_ID) {
    return undefined
  }
  const worktree = resolvedTarget?.worktree ?? getLocalFloorRuntimeWorkspace(state, worktreeId)
  if (
    !worktree &&
    parseWorkspaceKey(worktreeId ?? state.activeWorktreeId ?? '')?.type === 'folder'
  ) {
    return getMultiRepoFolderRuntime(state, worktreeId, appPlatform, wslContext)
  }
  const repo = resolvedTarget?.repo ?? getLocalRuntimeRepoForWorktree(state, worktree)
  if (!isLocalRuntimeRepo(repo) || !isLocalRuntimeWorktree(worktree)) {
    return undefined
  }
  const floorId = resolvedTarget
    ? (resolvedTarget.worktree.projectId ?? resolvedTarget.worktree.repoId)
    : getLocalPreflightFloorId(state, worktreeId)
  const floor = getLocalRuntimeFloor(state, floorId, repo.id)
  const floorRuntimePreference = getWorkspaceRuntimePreference(
    floor?.localWindowsRuntimePreference,
    worktree?.path ?? repo?.path
  )

  return resolveFloorExecutionRuntime({
    appPlatform,
    projectId: floorId,
    projectRuntimePreference: floorRuntimePreference,
    globalWindowsRuntimeDefault:
      state.settings?.localWindowsRuntimeDefault ??
      deriveGlobalWindowsRuntimeDefaultFromLegacySettings(state.settings).defaultRuntime,
    wslAvailable: wslContext.wslAvailable,
    availableWslDistros: wslContext.availableWslDistros
  })
}

export function getGlobalWindowsExecutionRuntimeContext(
  state: LocalFloorRuntimeState,
  worktreeId?: string | null,
  appPlatform: NodeJS.Platform = getRendererAppPlatform(),
  wslContext: LocalFloorRuntimeWslContext = {}
): FloorExecutionRuntimeResolution | undefined {
  if (
    appPlatform !== 'win32' ||
    worktreeId ||
    state.activeRepoId ||
    state.activeWorktreeId ||
    !state.settings?.localWindowsRuntimeDefault
  ) {
    return undefined
  }
  return resolveFloorExecutionRuntime({
    appPlatform: 'win32',
    projectId: getLocalPreflightFloorId(state, worktreeId),
    projectRuntimePreference: { kind: 'inherit-global' },
    globalWindowsRuntimeDefault: state.settings.localWindowsRuntimeDefault,
    ...wslContext
  })
}

export function getLocalRepoFloorExecutionRuntimeContext(
  state: LocalFloorRuntimeState,
  repoId: string | null | undefined,
  appPlatform: NodeJS.Platform = getRendererAppPlatform(),
  wslContext: LocalFloorRuntimeWslContext = {}
): FloorExecutionRuntimeResolution | undefined {
  if (appPlatform !== 'win32' || !repoId) {
    return undefined
  }

  const repo = getIndexedRepoMap(state.repos ?? EMPTY_REPOS).get(repoId)
  if (!isLocalRuntimeRepo(repo)) {
    return undefined
  }
  const floor = getLocalRuntimeFloor(state, repoId, repo.id)
  const floorId = floor?.id ?? repoId
  const floorRuntimePreference = getWorkspaceRuntimePreference(
    floor?.localWindowsRuntimePreference,
    repo?.path
  )

  return resolveFloorExecutionRuntime({
    appPlatform,
    projectId: floorId,
    projectRuntimePreference: floorRuntimePreference,
    globalWindowsRuntimeDefault:
      state.settings?.localWindowsRuntimeDefault ??
      deriveGlobalWindowsRuntimeDefaultFromLegacySettings(state.settings).defaultRuntime,
    wslAvailable: wslContext.wslAvailable,
    availableWslDistros: wslContext.availableWslDistros
  })
}

export function getLocalPreflightContext(
  state: AppState,
  appPlatform: NodeJS.Platform = getRendererAppPlatform(),
  wslContext: LocalFloorRuntimeWslContext = getCachedLocalFloorRuntimeWslContext()
): LocalPreflightContext {
  // Why: forge CLIs are checked on the focused workspace's owner, else the default scope host.
  const host = getActiveWorkspaceOwnerTarget(state) ?? defaultScopeHost(state.settings)
  if (host.kind === 'environment') {
    return { runtimeContextKey: getEnvironmentRuntimeContextKey(host.environmentId) }
  }
  const floorRuntime = getLocalFloorExecutionRuntimeContext(
    state,
    undefined,
    appPlatform,
    wslContext
  )
  if (floorRuntime) {
    return getFloorRuntimePreflightContext(floorRuntime)
  }
  const wslDistro = getLocalPreflightWslDistro(state)
  return wslDistro ? getWslPreflightContext(wslDistro) : undefined
}

export function getLocalAgentPreflightContext(
  state: AppState,
  appPlatform: NodeJS.Platform = getRendererAppPlatform(),
  wslContext: LocalFloorRuntimeWslContext = getCachedLocalFloorRuntimeWslContext(),
  worktreeId?: string | null
): LocalPreflightContext {
  // Why: Floating owns native host authority and must not inherit any agent runtime fallback.
  if (worktreeId === FLOATING_TERMINAL_WORKTREE_ID) {
    return undefined
  }
  const floorRuntime = getLocalFloorExecutionRuntimeContext(
    state,
    worktreeId,
    appPlatform,
    wslContext
  )
  if (floorRuntime) {
    return getFloorRuntimePreflightContext(floorRuntime)
  }

  // Global Agents settings can precede project activation; respect local Windows/WSL defaults independently of remote focus (#18837).
  const globalRuntime = getGlobalWindowsExecutionRuntimeContext(
    !worktreeId && isActiveWorkspaceOnAnotherHost(state)
      ? { ...state, activeRepoId: null, activeWorktreeId: null }
      : state,
    worktreeId,
    appPlatform,
    wslContext
  )
  if (globalRuntime) {
    return getFloorRuntimePreflightContext(globalRuntime)
  }

  const explicitAgentRuntime = appPlatform === 'win32' ? state.settings?.localAgentRuntime : null
  if (explicitAgentRuntime === 'host') {
    return getFloorRuntimePreflightContext(
      resolveFloorExecutionRuntime({
        appPlatform: 'win32',
        projectId: getLocalPreflightFloorId(state, worktreeId),
        projectRuntimePreference: { kind: 'windows-host' },
        globalWindowsRuntimeDefault: deriveGlobalWindowsRuntimeDefaultFromLegacySettings(
          state.settings
        ).defaultRuntime
      })
    )
  }
  if (explicitAgentRuntime === 'wsl') {
    const explicitDistro = state.settings?.localAgentWslDistro?.trim()
    if (explicitDistro) {
      return getFloorRuntimePreflightContext(
        resolveFloorExecutionRuntime({
          appPlatform: 'win32',
          projectId: getLocalPreflightFloorId(state, worktreeId),
          projectRuntimePreference: { kind: 'wsl', distro: explicitDistro },
          globalWindowsRuntimeDefault: deriveGlobalWindowsRuntimeDefaultFromLegacySettings(
            state.settings
          ).defaultRuntime
        })
      )
    }
    return getFloorRuntimePreflightContext(
      resolveFloorExecutionRuntime({
        appPlatform: 'win32',
        projectId: getLocalPreflightFloorId(state, worktreeId),
        projectRuntimePreference: { kind: 'inherit-global' },
        globalWindowsRuntimeDefault: deriveGlobalWindowsRuntimeDefaultFromLegacySettings(
          state.settings
        ).defaultRuntime
      })
    )
  }

  const wslDistro = getLocalPreflightWslDistro(state, worktreeId)
  if (wslDistro) {
    return getWslPreflightContext(wslDistro)
  }
  return undefined
}

function isActiveWorkspaceOnAnotherHost(state: AppState): boolean {
  const activeWorktree = getLocalFloorRuntimeWorkspace(state, undefined)
  const repo = getLocalRuntimeRepoForWorktree(state, activeWorktree)
  return Boolean(repo) && (!isLocalRuntimeRepo(repo) || !isLocalRuntimeWorktree(activeWorktree))
}

function getLocalPreflightWslDistro(
  state: LocalFloorRuntimeState,
  worktreeId?: string | null
): string | null {
  const activeWorktree = getLocalFloorRuntimeWorkspace(state, worktreeId)
  const repo = getLocalRuntimeRepoForWorktree(state, activeWorktree)
  if (!isLocalRuntimeRepo(repo) || !isLocalRuntimeWorktree(activeWorktree)) {
    return getWslDistroFromPath(getMultiRepoFolder(state, worktreeId)?.folderPath)
  }
  return getWslDistroFromPath(activeWorktree?.path ?? repo.path)
}

function getLocalRuntimeRepoForWorktree(
  state: LocalFloorRuntimeState,
  worktree?: Pick<Worktree, 'repoId' | 'hostId'> | null
): Pick<Repo, 'id' | 'path' | 'connectionId' | 'executionHostId'> | undefined {
  if (!worktree && parseWorkspaceKey(state.activeWorktreeId ?? '')?.type === 'folder') {
    return undefined
  }
  const repoId = worktree?.repoId ?? state.activeRepoId
  if (worktree) {
    const repos = getIndexedReposById(state.repos ?? EMPTY_REPOS, worktree.repoId).filter(
      (repo) => !worktree.hostId || getRepoExecutionHostId(repo) === worktree.hostId
    )
    return repos.length === 1 ? repos[0] : undefined
  }
  return repoId ? getIndexedRepoMap(state.repos ?? EMPTY_REPOS).get(repoId) : undefined
}

function isLocalRuntimeRepo(
  repo?: Pick<Repo, 'connectionId' | 'executionHostId'> | null
): repo is Pick<Repo, 'id' | 'path' | 'connectionId' | 'executionHostId'> {
  return !!repo && getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
}

function isLocalRuntimeWorktree(worktree?: Pick<Worktree, 'hostId'> | null): boolean {
  return !worktree?.hostId || worktree.hostId === LOCAL_EXECUTION_HOST_ID
}

function getLocalRuntimeFloor(state: LocalFloorRuntimeState, floorId: string, repoId: string) {
  return state.projects?.find((entry) => entry.id === floorId || floorMatchesRepo(entry, repoId))
}

function getLocalPreflightFloorId(
  state: LocalFloorRuntimeState,
  worktreeId?: string | null
): string {
  const activeWorktree = getLocalFloorRuntimeWorkspace(state, worktreeId)
  return (
    activeWorktree?.projectId ?? activeWorktree?.repoId ?? state.activeRepoId ?? 'local-project'
  )
}

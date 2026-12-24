import type { Repo } from '../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import {
  resolveLocalFloorRuntimeForRepo,
  type FloorRuntimeResolutionStore
} from './local-project-runtime-resolution'
import type { FloorExecutionRuntimeResolution } from '../../../shared/execution-host/project-execution-runtime'
import { wslHostsOptedIn } from '../../wsl/host-lifecycle/wsl-host-gate'
import { isWslDriveLegacyGitRepo } from '../../../shared/remote-runtime/wsl-hosts/wsl-hosts-setting'
import { assertWslBridgePathOnline } from '../../wsl/host-lifecycle/wsl-bridge-offline'

export type LocalFloorGitExecOptions = {
  cwd: string
  wslDistro?: string
}

export type LocalFloorWorktreeGitOptions = {
  wslDistro?: string
}

export type LocalFloorGhExecOptions = LocalFloorWorktreeGitOptions & {
  ghAccount?: Repo['ghAccount']
}

export function getLocalFloorGitExecOptions(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): LocalFloorGitExecOptions {
  // Keep Git aligned with agent/terminal runtimes; repair states must not silently select host Git.
  return getLocalFloorGitExecOptionsForRuntime(repo, resolveLocalFloorRuntimeForRepo(store, repo))
}

function getLocalFloorGitExecOptionsForRuntime(
  repo: Repo,
  floorRuntime: FloorExecutionRuntimeResolution | undefined
): LocalFloorGitExecOptions {
  if (!floorRuntime) {
    return { cwd: repo.path }
  }
  if (floorRuntime.status === 'repair-required') {
    throw new Error(
      `Project runtime requires repair before git execution: ${floorRuntime.repair.reason}`
    )
  }
  if (floorRuntime.runtime.kind === 'wsl' && floorRuntime.runtime.git !== 'windows-host') {
    return { cwd: repo.path, wslDistro: floorRuntime.runtime.distro }
  }
  return { cwd: repo.path }
}

export function getLocalFloorWorktreeGitOptions(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): LocalFloorWorktreeGitOptions {
  const { wslDistro } = getLocalFloorGitExecOptions(store, repo)
  return wslDistro ? { wslDistro } : {}
}

/** Include the repo’s gh account binding; worktree Git options alone use the ambient login. */
export function getLocalFloorGhExecOptions(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): LocalFloorGhExecOptions {
  // gh/glab often run with no cwd, only the distro: refuse by the project's own path, so a moved
  // project's runtime in the same distro keeps working (slice 10).
  assertWslBridgePathOnline(repo.path)
  return {
    ...getLocalFloorWorktreeGitOptions(store, repo),
    ...(repo.ghAccount ? { ghAccount: repo.ghAccount } : {})
  }
}

/** Speculative prefetch falls back to host Git for unresolved runtimes instead of raising a repair error. */
export function getWorktreeCreatePrefetchGitOptions(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): LocalFloorWorktreeGitOptions {
  if (isFolderRepo(repo)) {
    return {}
  }
  const floorRuntime = resolveLocalFloorRuntimeForRepo(store, repo)
  if (!floorRuntime || floorRuntime.status !== 'resolved') {
    return {}
  }
  return getLocalFloorWorktreeGitOptionsForRuntime(repo, floorRuntime)
}

/** Base-ref and remote-identity reads follow the runtime only once the user opted in to WSL hosts. */
export function getFloorRuntimeReadGitOptions(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): LocalFloorWorktreeGitOptions {
  const settings = store.getSettings?.()
  if (!wslHostsOptedIn(settings)) {
    return {}
  }
  // Pre-rollout repos keep reading on the host, as they did before WSL hosts.
  return isWslDriveLegacyGitRepo(settings, repo.id)
    ? {}
    : getWorktreeCreatePrefetchGitOptions(store, repo)
}

export function getLocalFloorWorktreeGitOptionsForRuntime(
  repo: Repo,
  floorRuntime: FloorExecutionRuntimeResolution | undefined
): LocalFloorWorktreeGitOptions {
  // Reuse batch-resolved runtimes to avoid rescanning projects per repo during polls.
  const { wslDistro } = getLocalFloorGitExecOptionsForRuntime(repo, floorRuntime)
  return wslDistro ? { wslDistro } : {}
}

/** Unresolved runtimes retain Windows-side worktree placement instead of blocking creation. */
export function getWorktreeMirrorDistro(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): string | undefined {
  return getWorktreeMirrorDistroForRuntime(resolveLocalFloorRuntimeForRepo(store, repo))
}

export function getWorktreeMirrorDistroForRuntime(
  floorRuntime: FloorExecutionRuntimeResolution | undefined
): string | undefined {
  if (!floorRuntime || floorRuntime.status !== 'resolved') {
    return undefined
  }
  // Windows Git can't use a worktree WSL Git would create inside the distro.
  return floorRuntime.runtime.kind === 'wsl' && floorRuntime.runtime.git !== 'windows-host'
    ? floorRuntime.runtime.distro
    : undefined
}

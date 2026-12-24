import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../shared/execution-host/execution-host'
import { getFloorIdentityKey } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import type { Repo } from '../../../../../shared/repository/repo-types'

export type AutomationFloorGroup = {
  projectKey: string
  repo: Repo
  sources: Repo[]
}

export function getAutomationFloorGroups(
  repos: readonly Repo[],
  selectedRepoId: string
): AutomationFloorGroup[] {
  const groupsByFloor = new Map<string, AutomationFloorGroup>()
  for (const repo of repos) {
    const floorKey = getFloorIdentityKey(repo)
    const current = groupsByFloor.get(floorKey)
    if (!current) {
      groupsByFloor.set(floorKey, { projectKey: floorKey, repo, sources: [repo] })
      continue
    }
    current.sources.push(repo)
    if (compareAutomationFloorCandidate(repo, current.repo, selectedRepoId) < 0) {
      current.repo = repo
    }
  }
  return [...groupsByFloor.values()].map((group) => ({
    ...group,
    sources: [...group.sources].sort(compareAutomationFloorSource)
  }))
}

export function getAutomationFloorGroupForRepo(
  groups: readonly AutomationFloorGroup[],
  repoId: string
): AutomationFloorGroup | null {
  return groups.find((group) => group.sources.some((source) => source.id === repoId)) ?? null
}

export function getAutomationFloorSelectedSource(
  group: AutomationFloorGroup,
  repoId: string
): Repo {
  return group.sources.find((source) => source.id === repoId) ?? group.repo
}

function compareAutomationFloorCandidate(a: Repo, b: Repo, selectedRepoId: string): number {
  const aSelected = a.id === selectedRepoId
  const bSelected = b.id === selectedRepoId
  if (aSelected !== bSelected) {
    return aSelected ? -1 : 1
  }
  return compareAutomationFloorSource(a, b)
}

function compareAutomationFloorSource(a: Repo, b: Repo): number {
  const aLocal = getRepoExecutionHostId(a) === LOCAL_EXECUTION_HOST_ID
  const bLocal = getRepoExecutionHostId(b) === LOCAL_EXECUTION_HOST_ID
  if (aLocal !== bLocal) {
    return aLocal ? -1 : 1
  }
  return (a.addedAt ?? 0) - (b.addedAt ?? 0) || a.id.localeCompare(b.id)
}

export function getAutomationFloorRepoDetail(repo: Repo, hostLabel?: string | null): string {
  const label = hostLabel?.trim()
  return label ? `${label} · ${repo.path}` : repo.path
}

export function hasMultipleAutomationFloorHosts(repos: readonly Repo[]): boolean {
  const hostIds = new Set<string>()
  for (const repo of repos) {
    hostIds.add(getRepoExecutionHostId(repo))
    if (hostIds.size > 1) {
      return true
    }
  }
  return false
}

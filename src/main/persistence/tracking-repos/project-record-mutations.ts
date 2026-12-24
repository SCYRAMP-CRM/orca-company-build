import crypto from 'node:crypto'
import type {
  Floor,
  FloorCreateArgs,
  FloorHostSetup,
  FloorUpdateArgs
} from '../../../shared/project/project-types'
import { normalizeFloorRuntimePreference } from '../../../shared/execution-host/project-runtime-preference'

export type FloorRecordState = {
  projects: Floor[]
  projectHostSetups: FloorHostSetup[]
}

export function buildStandaloneFloorRecord(
  existingFloors: readonly Floor[],
  args: FloorCreateArgs,
  now: number = Date.now()
): Floor {
  const displayName = args.displayName.trim()
  if (!displayName) {
    throw new Error('Project displayName is required')
  }
  const id = args.id?.trim() || `proj_${crypto.randomUUID()}`
  if (existingFloors.some((entry) => entry.id === id)) {
    throw new Error(`Project already exists: ${id}`)
  }
  const shortCode = args.shortCode?.trim().toUpperCase() || undefined
  const members = args.members ? [...args.members] : undefined
  const sourceRepoIds = [
    ...new Set(
      (members ?? [])
        .map((member) => member.repoId?.trim())
        .filter((repoId): repoId is string => Boolean(repoId))
    )
  ]
  return {
    id,
    displayName,
    badgeColor: args.badgeColor?.trim() || '#64748b',
    ...(args.repoIcon !== undefined ? { repoIcon: args.repoIcon } : {}),
    ...(shortCode ? { shortCode } : {}),
    isStandalone: true,
    ...(members !== undefined ? { members } : {}),
    ...(args.config !== undefined ? { config: args.config } : {}),
    configUpdatedAt: now,
    sourceRepoIds,
    createdAt: now,
    updatedAt: now
  }
}

export function applyFloorRecordUpdates(
  floor: Floor,
  updates: FloorUpdateArgs['updates'],
  bumpLocalWorktreeScanGeneration: (repoId: string) => void,
  now: number = Date.now()
): void {
  let touchedPortableConfig = false
  if ('displayName' in updates && typeof updates.displayName === 'string') {
    const trimmed = updates.displayName.trim()
    if (trimmed) {
      floor.displayName = trimmed
      touchedPortableConfig = true
    }
  }
  if ('badgeColor' in updates && typeof updates.badgeColor === 'string') {
    const trimmed = updates.badgeColor.trim()
    if (trimmed) {
      floor.badgeColor = trimmed
      touchedPortableConfig = true
    }
  }
  if ('repoIcon' in updates) {
    if (updates.repoIcon === undefined) {
      delete floor.repoIcon
    } else {
      floor.repoIcon = updates.repoIcon
    }
    touchedPortableConfig = true
  }
  if ('shortCode' in updates) {
    const normalized = updates.shortCode?.trim().toUpperCase()
    if (!normalized) {
      delete floor.shortCode
    } else {
      floor.shortCode = normalized
    }
    touchedPortableConfig = true
  }
  if ('members' in updates) {
    if (updates.members === undefined) {
      delete floor.members
    } else {
      floor.members = [...updates.members]
    }
    touchedPortableConfig = true
  }
  if ('config' in updates) {
    if (updates.config === undefined) {
      delete floor.config
    } else {
      floor.config = updates.config
    }
    touchedPortableConfig = true
  }
  if ('localWindowsRuntimePreference' in updates) {
    for (const repoId of floor.sourceRepoIds) {
      bumpLocalWorktreeScanGeneration(repoId)
    }
    if (updates.localWindowsRuntimePreference === undefined) {
      delete floor.localWindowsRuntimePreference
    } else {
      floor.localWindowsRuntimePreference = normalizeFloorRuntimePreference(
        updates.localWindowsRuntimePreference
      )
    }
  }
  if (touchedPortableConfig) {
    floor.configUpdatedAt = Math.max(now, (floor.configUpdatedAt ?? 0) + 1)
  }
  floor.updatedAt = now
}

export function removeStandaloneFloorRecord(
  state: FloorRecordState,
  floorId: string
): { project: Floor; removedSetups: boolean } | null {
  const index = state.projects.findIndex((entry) => entry.id === floorId)
  if (index === -1) {
    return null
  }
  const floor = state.projects[index]!
  if (!floor.isStandalone) {
    throw new Error(`Cannot delete repo-derived project directly: ${floorId}`)
  }
  state.projects.splice(index, 1)
  const remainingSetups = state.projectHostSetups.filter(
    (setup) => setup.projectId !== floorId || Boolean(setup.repoId)
  )
  const removedSetups = remainingSetups.length !== state.projectHostSetups.length
  if (removedSetups) {
    state.projectHostSetups = remainingSetups
  }
  return { project: { ...floor }, removedSetups }
}

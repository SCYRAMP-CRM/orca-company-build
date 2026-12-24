import type {
  FindOrcaProfileFloorsByPathArgs,
  FindOrcaProfileFloorsByPathResult
} from '../../../shared/orca-profiles/orca-profiles'
import { getOrcaProfileListState } from '../profile-index-store'
import { readProfileState } from '../project-transfer/profile-project-state-file'
import { repoPhysicalKey } from '../project-transfer/profile-project-worktree-identity'

function cleanOptionalString(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function findOrcaProfileFloorsByPath(
  args: FindOrcaProfileFloorsByPathArgs,
  userDataPath: string
): FindOrcaProfileFloorsByPathResult {
  const path = args.path.trim()
  if (!path) {
    throw new Error('invalid_orca_profile_project_path')
  }

  const excludeProfileId = cleanOptionalString(args.excludeProfileId)
  const candidateKey = repoPhysicalKey({
    path,
    connectionId: cleanOptionalString(args.connectionId),
    executionHostId: args.executionHostId ?? undefined
  })
  const floors: FindOrcaProfileFloorsByPathResult['projects'] = []

  for (const profile of getOrcaProfileListState(userDataPath).profiles) {
    if (profile.id === excludeProfileId) {
      continue
    }
    const state = readProfileState(profile.id, userDataPath)
    for (const repo of state.repos) {
      if (repoPhysicalKey(repo) !== candidateKey) {
        continue
      }
      floors.push({
        profileId: profile.id,
        profileName: profile.name,
        profileKind: profile.kind,
        repoId: repo.id,
        repoName: repo.displayName || repo.path
      })
    }
  }

  return { projects: floors }
}

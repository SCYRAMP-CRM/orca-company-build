import type {
  TransferOrcaProfileFloorArgs,
  TransferOrcaProfileFloorResult
} from '../../../shared/orca-profiles/orca-profiles'
import { getOrcaProfileListState, readProfileIndex } from '../profile-index-store'
import { getOrcaProfileIndexPath } from '../profile-storage-paths'
import {
  readProfileFloorTransferState,
  writeProfileFloorDomainChanges
} from './profile-project-domain-state'
import {
  prepareProfileFloorDomainChanges,
  type ProfileFloorDomainChanges
} from './profile-project-domain-changes'
import { createProfileFloorDomainMoveIntent } from './profile-project-domain-move-intent'
import { removeSourceRepo } from './profile-project-source-removal'
import {
  applyPayloadToTarget,
  createTargetRepo,
  assertRepoHasNoCrossStoreLinkedWorkspace,
  createTransferPayload
} from './profile-project-transfer-payload'
import { repoPhysicalKey } from './profile-project-worktree-identity'
import { migrateProfileFloorTransferParticipant } from './profile-project-transfer-migration'
import {
  persistProfileFloorMoveIntent,
  recoverPendingProfileFloorMoves,
  removeProfileFloorMoveIntent
} from './profile-project-move-intent'
import type { ProfileFloorMoveIntent } from './profile-project-move-record'

function assertKnownProfiles(args: TransferOrcaProfileFloorArgs, userDataPath: string): void {
  const profiles = getOrcaProfileListState(userDataPath).profiles
  const ids = new Set(profiles.map((profile) => profile.id))
  if (!ids.has(args.sourceProfileId)) {
    throw new Error('unknown_source_orca_profile')
  }
  if (!ids.has(args.targetProfileId)) {
    throw new Error('unknown_target_orca_profile')
  }
  if (args.sourceProfileId === args.targetProfileId) {
    throw new Error('matching_orca_profile_transfer')
  }
}

export function transferOrcaProfileFloor(
  args: TransferOrcaProfileFloorArgs,
  userDataPath: string
): TransferOrcaProfileFloorResult {
  // Refuse a linked move before the profile lookup, recovery or storage migration can write anything.
  const indexedIds = new Set(
    readProfileIndex(getOrcaProfileIndexPath(userDataPath))?.profiles.map((profile) => profile.id)
  )
  if (
    indexedIds.has(args.sourceProfileId) &&
    indexedIds.has(args.targetProfileId) &&
    args.sourceProfileId !== args.targetProfileId
  ) {
    const unrecoveredSource = readProfileFloorTransferState(args.sourceProfileId, userDataPath)
    assertRepoHasNoCrossStoreLinkedWorkspace(unrecoveredSource.state, args.repoId)
  }
  assertKnownProfiles(args, userDataPath)
  recoverPendingProfileFloorMoves(userDataPath)
  let sourceSnapshot = readProfileFloorTransferState(args.sourceProfileId, userDataPath)
  let targetSnapshot = readProfileFloorTransferState(args.targetProfileId, userDataPath)
  const sourceRepo = sourceSnapshot.state.repos.find((repo) => repo.id === args.repoId)
  if (!sourceRepo) {
    throw new Error('unknown_source_repo')
  }
  const duplicate = targetSnapshot.state.repos.find(
    (repo) => repoPhysicalKey(repo) === repoPhysicalKey(sourceRepo)
  )
  if (duplicate) {
    return {
      status: 'duplicate-target',
      sourceProfileId: args.sourceProfileId,
      targetProfileId: args.targetProfileId,
      sourceRepoId: sourceRepo.id,
      duplicateRepoId: duplicate.id
    }
  }

  let moveIntent: ProfileFloorMoveIntent | undefined
  if (targetSnapshot.revision === undefined) {
    targetSnapshot = migrateProfileFloorTransferParticipant(
      args.targetProfileId,
      userDataPath,
      targetSnapshot
    )
  }
  if (args.mode === 'move' && sourceSnapshot.revision === undefined) {
    sourceSnapshot = migrateProfileFloorTransferParticipant(
      args.sourceProfileId,
      userDataPath,
      sourceSnapshot
    )
  }

  const sourceState = sourceSnapshot.state
  const targetState = targetSnapshot.state
  const targetRepo = createTargetRepo(sourceRepo, targetState, args.mode === 'copy')
  const payload = createTransferPayload({
    sourceState,
    sourceRepo,
    targetRepo,
    includeSessions: args.mode === 'move'
  })
  const targetAfterState = applyPayloadToTarget(targetState, payload)
  const sourceAfterState =
    args.mode === 'move' ? removeSourceRepo(sourceState, sourceRepo.id) : undefined
  if (targetSnapshot.documents === undefined || targetSnapshot.revision === undefined) {
    throw new Error('Profile transfer requires an established SQLite target')
  }
  const targetChanges = prepareProfileFloorDomainChanges(
    targetSnapshot.revision,
    targetSnapshot.documents,
    targetAfterState
  )
  let sourceChanges: ProfileFloorDomainChanges | undefined
  if (sourceAfterState !== undefined) {
    if (sourceSnapshot.documents === undefined || sourceSnapshot.revision === undefined) {
      throw new Error('Profile move requires an established SQLite source')
    }
    sourceChanges = prepareProfileFloorDomainChanges(
      sourceSnapshot.revision,
      sourceSnapshot.documents,
      sourceAfterState
    )
  }
  if (sourceChanges !== undefined) {
    moveIntent = createProfileFloorDomainMoveIntent({
      sourceProfileId: args.sourceProfileId,
      targetProfileId: args.targetProfileId,
      source: sourceChanges,
      target: targetChanges
    })
    persistProfileFloorMoveIntent(userDataPath, moveIntent)
  }
  writeProfileFloorDomainChanges(args.targetProfileId, userDataPath, targetChanges)
  if (sourceChanges !== undefined) {
    writeProfileFloorDomainChanges(args.sourceProfileId, userDataPath, sourceChanges)
    if (moveIntent) {
      removeProfileFloorMoveIntent(userDataPath, moveIntent.id)
    }
  }
  return {
    status: 'transferred',
    mode: args.mode,
    sourceProfileId: args.sourceProfileId,
    targetProfileId: args.targetProfileId,
    sourceRepoId: sourceRepo.id,
    targetRepoId: targetRepo.id,
    targetProjectId: payload.targetProjectId
  }
}

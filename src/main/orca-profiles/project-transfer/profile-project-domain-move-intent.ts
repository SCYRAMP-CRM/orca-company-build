import { randomUUID } from 'node:crypto'
import type { ProfileFloorDomainMoveIntent } from './profile-project-move-record'

import {
  profileFloorDomainDigests,
  profileFloorDomainFingerprint,
  type ProfileFloorDomainChanges
} from './profile-project-domain-changes'
import {
  readProfileFloorTransferState,
  type ReadProfileFloorTransferResult
} from './profile-project-domain-state'

export function createProfileFloorDomainMoveIntent(args: {
  sourceProfileId: string
  targetProfileId: string
  source: ProfileFloorDomainChanges
  target: ProfileFloorDomainChanges
}): ProfileFloorDomainMoveIntent {
  return { version: 2, id: randomUUID(), ...args }
}

export function readProfileFloorDomainMoveState(
  userDataPath: string,
  intent: ProfileFloorDomainMoveIntent
): { sourceBefore: boolean; sourceAfter: boolean; targetBefore: boolean; targetAfter: boolean } {
  const source = readProfileFloorTransferState(intent.sourceProfileId, userDataPath)
  const target = readProfileFloorTransferState(intent.targetProfileId, userDataPath)
  if (source.documents === undefined || target.documents === undefined) {
    throw new Error(`Profile move ${intent.id} no longer has two SQLite participants`)
  }
  return {
    sourceBefore: matches(
      source,
      intent.source.expectedRevision,
      profileFloorDomainFingerprint(intent.source.before)
    ),
    targetBefore: matches(
      target,
      intent.target.expectedRevision,
      profileFloorDomainFingerprint(intent.target.before)
    ),
    sourceAfter: matches(source, intent.source.expectedRevision + 1, intent.source.afterHash),
    targetAfter: matches(target, intent.target.expectedRevision + 1, intent.target.afterHash)
  }
}

function matches(
  snapshot: ReadProfileFloorTransferResult,
  revision: number,
  hash: string
): boolean {
  return (
    snapshot.revision === revision &&
    snapshot.documents !== undefined &&
    profileFloorDomainFingerprint(profileFloorDomainDigests(snapshot.documents)) === hash
  )
}

import type {
  TransferOrcaProfileFloorArgs,
  TransferOrcaProfileFloorResult
} from '../../../shared/orca-profiles/orca-profiles'
import type { Store } from '../../persistence/loading-store/store'
import { transferOrcaProfileFloor } from './profile-project-transfer'
import { hasOrcaProfileStateDatabase } from '../profile-storage-paths'
import './profile-project-move-intent'
import { profileHasPendingFloorMove } from './profile-project-move-record'
import { flushActiveProfileBeforeFileMutation } from '../storage/profile-persistence-deadline'

/** Keep the active Store stopped until file mutation either succeeds or proves unchanged. */
export async function transferActiveProfileFloor(
  args: TransferOrcaProfileFloorArgs,
  userDataPath: string,
  store: Pick<Store, 'beginProfileMaintenance'>,
  reopenSource: () => Promise<void>
): Promise<TransferOrcaProfileFloorResult> {
  const hadDatabase = hasOrcaProfileStateDatabase(args.sourceProfileId, userDataPath)
  const pendingMove = profileHasPendingFloorMove(args.sourceProfileId, userDataPath)
  const maintenance = await flushActiveProfileBeforeFileMutation(store, { flush: !pendingMove })
  let result: TransferOrcaProfileFloorResult
  try {
    if (profileHasPendingFloorMove(args.sourceProfileId, userDataPath)) {
      throw new Error('active_source_orca_profile_move_requires_recovery')
    }
    result = transferOrcaProfileFloor(args, userDataPath)
  } catch (error) {
    const needsRecovery =
      (!hadDatabase && hasOrcaProfileStateDatabase(args.sourceProfileId, userDataPath)) ||
      profileHasPendingFloorMove(args.sourceProfileId, userDataPath)
    // Further writes would invalidate a retained move's recovery revision.
    await (needsRecovery ? reopenSource() : maintenance.resume())
    throw error
  }
  if (result.status !== 'transferred' || args.mode !== 'move') {
    await maintenance.resume()
  }
  return result
}

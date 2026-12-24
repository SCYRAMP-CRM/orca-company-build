// What this computer has already put in the CRM. Losing it is safe: the CRM knows every issue by its
// own id and every history line by number, so sending again changes nothing.
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GoalSyncProblem } from '../../shared/goal-sync/goal-sync-contract'

export type GoalSyncSent = {
  /** The item version last accepted; 0 while history is still being sent. */
  version: number
  lastEventId: number
  /** History read up to this event id. */
  noteId: number
  outcome: 'synced' | 'removed' | 'refused'
  keptFromCrm: boolean
}

export type GoalSyncState = {
  /** The connection the person turned it on for (the key id of the code, never its secret). A new
   *  connection may be another person or organization, so it must be turned on again. */
  keyId: string | null
  items: Record<string, GoalSyncSent>
  lastSyncedAt: string | null
  problem: GoalSyncProblem | null
}

export const emptyGoalSyncState = (): GoalSyncState => ({
  keyId: null,
  items: {},
  lastSyncedAt: null,
  problem: null
})

const statePath = (userDataPath: string): string => join(userDataPath, 'orca-goal-sync.json')

export async function readGoalSyncState(userDataPath: string): Promise<GoalSyncState> {
  try {
    const state: Partial<GoalSyncState> = JSON.parse(
      await readFile(statePath(userDataPath), 'utf8')
    )
    return { ...emptyGoalSyncState(), ...state }
  } catch {
    return emptyGoalSyncState()
  }
}

export async function writeGoalSyncState(
  userDataPath: string,
  state: GoalSyncState
): Promise<void> {
  const path = statePath(userDataPath)
  // Why: a half-written file must never replace a good one.
  const staging = `${path}.${process.pid}.tmp`
  await writeFile(staging, JSON.stringify(state), { mode: 0o600 })
  await rename(staging, path)
}

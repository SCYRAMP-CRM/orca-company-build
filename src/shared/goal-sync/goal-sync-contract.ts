// Item 118: this computer's bot issues kept as goals in the CRM. What the switch on "All chats" reads and shows.

/** Why the last send did not finish; null when it did. */
export type GoalSyncProblem =
  | 'offline'
  | 'not-set-up'
  | 'disconnected'
  | 'other-computer'
  | 'refused'

export type GoalSyncStatus = {
  /** The person turned it on for the current CRM connection. */
  enabled: boolean
  /** This computer is connected to the CRM (the code under "All chats"). */
  connected: boolean
  total: number
  /** Issues whose latest change is in the CRM. */
  synced: number
  waiting: number
  /** Issues a person deleted in the CRM: they are not sent again. */
  removedInCrm: number
  refused: number
  /** Issues where a person's CRM edit was kept over Orca's value. */
  keptFromCrm: number
  lastSyncedAt: string | null
  nextAttemptAt: string | null
  problem: GoalSyncProblem | null
}

/** What the owner sees before turning it on: how much would go and who could read it. */
export type GoalSyncPreview = {
  organization: string
  /** People in the organization who can read Goals. */
  readers: number
  issues: number
  openIssues: number
  closedIssues: number
  bots: number
  /** History lines that would be sent as goal comments. */
  comments: number
  /** Passages that looked like a password or key and are replaced before sending. */
  hiddenSecrets: number
  /** Files on issues stay on this computer. */
  filesKeptHere: number
}

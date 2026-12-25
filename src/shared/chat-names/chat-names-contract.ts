/** Step 5: the chat and workspace names this computer keeps in the CRM. Names and times only:
 *  no field here can carry a message. */
export type ChatNameEntry = {
  chatId: string
  chatName: string
  workspaceName: string
  /** The display name of the chat's project (the name its sidebar group carries), so another computer can
   *  place the chat inside the same project. Optional: an older computer, or a workspace with no
   *  project, sends none. A name only: no path, no id. */
  projectName?: string | null
  lastActiveAt: string | null
}

export type ListedChatName = ChatNameEntry & { deviceId: string; computerName: string }

export type ChatNamesComputer = {
  id: string
  deviceId: string
  name: string
  lastSyncAt: string | null
}

/** Why the last send did not go through; `disconnected` means a new code is needed. */
export type ChatNamesProblem =
  | 'offline'
  | 'not-set-up'
  | 'disconnected'
  | 'other-computer'
  | 'refused'
  /** The account already has as many connected computers as the CRM allows. */
  | 'too-many-computers'
  /** The CRM ended this Orca's own sign-in; sign in again. */
  | 'signed-out'

export type ChatNamesStatus = {
  connected: boolean
  thisDeviceId: string | null
  /** The name this computer gives itself in the CRM list: the device name shown next to its own threads. */
  thisComputerName: string
  /** When the CRM last answered; the lists below are the copy from then. */
  lastSentAt: string | null
  problem: ChatNamesProblem | null
  computers: ChatNamesComputer[]
  chats: ListedChatName[]
  /** Where each other computer's Orca opens, by computer id. Kept on this computer only. */
  addresses: Record<string, string>
  /** Present when this Orca can sign in to the CRM itself; `name` is null while signed out. Never the
   *  password or the session. */
  signIn?: { name: string | null; sending?: ChatNamesSignedInSending }
}

/** What a signed-in computer sends: its own names to this account; nothing of its own because a code
 *  connection already sends; or nothing because it sends for another account. */
export type ChatNamesSignedInSending = 'this-account' | 'by-code' | 'other-account'

export type ChatNamesSignInFailure = 'wrong' | 'not-allowed' | 'too-many' | 'offline'

export type ChatNamesSignInAnswer = {
  failure: ChatNamesSignInFailure | null
  status: ChatNamesStatus
}

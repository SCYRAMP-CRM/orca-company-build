import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  ChatNamesComputer,
  ChatNamesProblem,
  ListedChatName
} from '../../shared/chat-names/chat-names-contract'

/** This computer's copy: its key and the last list the CRM sent back. Owner-only on disk. */
export type ChatNamesState = {
  code: string
  /** The CRM the code was entered for. */
  crm?: string
  lastSentAt: string | null
  problem: ChatNamesProblem | null
  computers: ChatNamesComputer[]
  chats: ListedChatName[]
}

const statePath = (userDataPath: string): string => join(userDataPath, 'orca-chat-names.json')

export async function readChatNamesState(userDataPath: string): Promise<ChatNamesState | null> {
  try {
    const state: ChatNamesState = JSON.parse(await readFile(statePath(userDataPath), 'utf8'))
    // Why: a build with no CRM address could save a code that nothing had accepted. Its owner
    // never saw it send, so it must not start sending after an update.
    const entered = Boolean(state.crm || state.lastSentAt)
    return entered && typeof state.code === 'string' && Array.isArray(state.chats) ? state : null
  } catch {
    return null
  }
}

export type ChatNamesWrite = (
  dir: string,
  op: 'state' | 'addresses' | 'account',
  value: unknown
) => Promise<void>
export async function writeChatNamesState(
  persist: ChatNamesWrite,
  userDataPath: string,
  state: ChatNamesState
): Promise<void> {
  await persist(userDataPath, 'state', state)
}

export async function removeChatNamesState(userDataPath: string): Promise<void> {
  await rm(statePath(userDataPath), { force: true })
}

const accountPath = (userDataPath: string): string =>
  join(userDataPath, 'orca-chat-names-account.json')

/** The account this computer's names were first sent to by sign-in, as a hash; null before any. A
 *  file that cannot be read throws, so that nothing is sent on a guess. */
export async function readSendingAccount(userDataPath: string): Promise<string | null> {
  let text: string
  try {
    text = await readFile(accountPath(userDataPath), 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
  const { accountKey } = JSON.parse(text) as { accountKey?: unknown }
  if (typeof accountKey !== 'string' || !accountKey) {
    throw new Error('orca-chat-names-account.json names no account')
  }
  return accountKey
}

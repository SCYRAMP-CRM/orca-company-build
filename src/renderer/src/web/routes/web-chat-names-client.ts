import { z } from 'zod'
import type {
  ChatNamesSignInAnswer,
  ChatNamesStatus
} from '../../../../shared/chat-names/chat-names-contract'
import { callRuntimeResult } from '../runtime/client/web-runtime-calls'

export const readChatNames = (): Promise<ChatNamesStatus> => callRuntimeResult('chatNames.status')
export const connectChatNames = (code: string): Promise<ChatNamesStatus> =>
  callRuntimeResult('chatNames.connect', { code }, 30_000)
export const disconnectChatNames = (): Promise<ChatNamesStatus> =>
  callRuntimeResult('chatNames.disconnect', undefined, 30_000)

/** Signs this computer's Orca in to the CRM; it may take two CRM requests. */
export const signInToCrm = (username: string, password: string): Promise<ChatNamesSignInAnswer> =>
  callRuntimeResult('chatNames.signIn', { username, password }, 45_000)
export const signOutOfCrm = (): Promise<ChatNamesStatus> =>
  callRuntimeResult('chatNames.signOut', undefined, 15_000)

const CRM_API = '/sam-crm/api'
const Csrf = z.object({ csrfToken: z.string() })
const Code = z.object({ code: z.string() })

async function json(response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new Error(`CRM answered ${response.status}`)
  }
  return response.json()
}

/** A one-time code for one computer, made with this browser's CRM sign-in (Orca Dev only). */
export async function makeChatNamesCode(): Promise<string> {
  const { csrfToken } = Csrf.parse(await json(await fetch(`${CRM_API}/auth/csrf-token`)))
  const response = await fetch(`${CRM_API}/org/orca/chat-names/computers`, {
    method: 'POST',
    headers: { 'x-csrf-token': csrfToken }
  })
  return Code.parse(await json(response)).code
}

export const setChatNamesComputerAddress = (
  deviceId: string,
  address: string | null
): Promise<ChatNamesStatus> =>
  callRuntimeResult('chatNames.setComputerAddress', { deviceId, address }, 15_000)

export const locateChatNamesChat = (chatId: string): Promise<{ workspaceId: string | null }> =>
  callRuntimeResult('chatNames.locate', { chatId }, 15_000)

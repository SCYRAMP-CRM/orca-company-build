import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { z } from 'zod'
import type { ChatNameEntry, ChatNamesProblem } from '../../shared/chat-names/chat-names-contract'

const DEFAULT_CRM_URL = 'https://d3blj8n8yhvyjy.cloudfront.net'

/** The CRM's address; a test points it at a server on this computer. */
export function chatNamesCrmUrl(override = process.env.ORCA_CRM_API_URL): string {
  if (!override) {
    return DEFAULT_CRM_URL
  }
  const url = new URL(override)
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('ORCA_CRM_API_URL must be https, or http on this computer')
  }
  return url.origin
}

/** The Notes screen is not part of this build: its relay is pointed at no CRM. */
export function crmNotesUrl(override = process.env.ORCA_CRM_API_URL): string {
  return override ? chatNamesCrmUrl(override) : 'https://crm.invalid'
}

const Everything = lazyZodSchema(() =>
  z.object({
    computers: z.array(
      z.object({
        id: z.string(),
        deviceId: z.string(),
        name: z.string(),
        lastSyncAt: z.string().nullable()
      })
    ),
    chats: z.array(
      z.object({
        deviceId: z.string(),
        computerName: z.string(),
        chatId: z.string(),
        chatName: z.string(),
        workspaceName: z.string(),
        // An older backend does not send it.
        projectName: z.string().nullable().optional(),
        lastActiveAt: z.string().nullable()
      })
    )
  })
)
export type CrmChatNames = z.infer<typeof Everything>

/** The person's list as the CRM answers it, or null when the answer is something else. */
export function parseCrmChatNames(body: unknown): CrmChatNames | null {
  const parsed = Everything.safeParse(body)
  return parsed.success ? parsed.data : null
}

export class ChatNamesCrmError extends Error {
  constructor(readonly problem: ChatNamesProblem) {
    super(`chat names: ${problem}`)
  }
}

function problemOf(status: number): ChatNamesProblem {
  if (status === 401) {
    return 'disconnected'
  }
  if (status === 409) {
    return 'other-computer'
  }
  if (status === 404 || status === 503) {
    return 'not-set-up'
  }
  return status >= 500 || status === 429 ? 'offline' : 'refused'
}

async function request(
  baseUrl: string,
  method: 'PUT' | 'DELETE',
  code: string,
  body?: unknown
): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}/v1/orca-computer/chat-names`, {
      method,
      headers: {
        authorization: `Orca-Computer ${code}`,
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    })
  } catch {
    throw new ChatNamesCrmError('offline')
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new ChatNamesCrmError(problemOf(response.status))
  }
  return response
}

export async function sendChatNames(
  baseUrl: string,
  code: string,
  snapshot: { deviceId: string; computerName: string; chats: ChatNameEntry[] }
): Promise<CrmChatNames> {
  const response = await request(baseUrl, 'PUT', code, snapshot)
  const list = parseCrmChatNames(await response.json().catch(() => null))
  if (!list) {
    // A sign-in page or proxy answering in the CRM's place.
    throw new ChatNamesCrmError('offline')
  }
  return list
}

export async function disconnectFromCrm(baseUrl: string, code: string): Promise<void> {
  await (await request(baseUrl, 'DELETE', code)).body?.cancel()
}

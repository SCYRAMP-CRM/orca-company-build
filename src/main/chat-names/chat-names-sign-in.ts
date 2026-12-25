import type {
  ChatNamesProblem,
  ChatNamesSignInFailure
} from '../../shared/chat-names/chat-names-contract'
import { chatNamesCrmUrl, parseCrmChatNames, type CrmChatNames } from './chat-names-crm'

const TIMEOUT_MS = 15_000

export type SignedInCopy = CrmChatNames & {
  /** The account's own name, to show who is signed in. */
  name: string
  readAt: string | null
  problem: ChatNamesProblem | null
}

type ReadAnswer = { list: CrmChatNames } | { problem: 'ended' | 'offline' | 'not-set-up' }

function failureOf(status: number): ChatNamesSignInFailure {
  if (status === 400 || status === 401) {
    return 'wrong'
  }
  // A disabled or client-portal account, or one the CRM will not let in from here.
  if (status === 403 || status === 426) {
    return 'not-allowed'
  }
  return status === 429 ? 'too-many' : 'offline'
}

function sessionToken(response: Response): string | null {
  for (const header of response.headers.getSetCookie()) {
    const match = /^crm_token=([A-Za-z0-9._~+/=-]{16,8192})(?:;|$)/.exec(header)
    if (match) {
      return match[1]!
    }
  }
  return null
}

function accountName(body: unknown): string | null {
  const user = (body as { user?: Record<string, unknown> } | null)?.user
  for (const value of [user?.fullName, user?.username, user?.email]) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim().slice(0, 128)
    }
  }
  return null
}

/** The owner's own CRM sign-in, for reading their chat names and nothing else: the only two CRM
 *  routes asked here are the login and the chat-names list. The password is used for one request and
 *  dropped. The session and the list live in this process's memory only, so a restart signs out. */
export class ChatNamesSignIn {
  private session: { token: string; copy: SignedInCopy } | null = null
  private refused = false
  /** Counts sign-ins and sign-outs, so a slow answer cannot bring an ended session back. */
  private turn = 0

  constructor(
    private readonly crmUrl: () => string = chatNamesCrmUrl,
    private readonly now: () => number = Date.now
  ) {}

  copy(): SignedInCopy | null {
    return this.session?.copy ?? null
  }

  /** True when the CRM ended the last session: the person has to sign in again. */
  ended(): boolean {
    return this.refused
  }

  async signIn(username: string, password: string): Promise<ChatNamesSignInFailure | null> {
    this.signOut()
    const turn = this.turn
    const login = await this.ask('/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username, password })
    })
    if (!login) {
      return 'offline'
    }
    if (!login.ok) {
      await login.body?.cancel()
      return failureOf(login.status)
    }
    const token = sessionToken(login)
    const name = accountName(await login.json().catch(() => null)) ?? username
    if (!token) {
      // A proxy or sign-in page answering in the CRM's place.
      return 'offline'
    }
    const answer = await this.list(token)
    if (turn !== this.turn) {
      return null
    }
    if ('list' in answer) {
      this.session = { token, copy: { ...answer.list, name, readAt: this.time(), problem: null } }
      return null
    }
    if (answer.problem === 'ended') {
      return 'not-allowed'
    }
    const copy = { computers: [], chats: [], name, readAt: null, problem: answer.problem }
    this.session = { token, copy }
    return null
  }

  /** Forgets the session and the list. */
  signOut(): void {
    this.turn += 1
    this.session = null
    this.refused = false
  }

  /** One look at the account's list; does nothing while signed out. */
  async read(): Promise<void> {
    const session = this.session
    if (!session) {
      return
    }
    const turn = this.turn
    const answer = await this.list(session.token)
    if (turn !== this.turn) {
      return
    }
    if ('list' in answer) {
      session.copy = { ...session.copy, ...answer.list, readAt: this.time(), problem: null }
    } else if (answer.problem === 'ended') {
      this.signOut()
      this.refused = true
    } else {
      session.copy = { ...session.copy, problem: answer.problem }
    }
  }

  private time(): string {
    return new Date(this.now()).toISOString()
  }

  private async list(token: string): Promise<ReadAnswer> {
    const response = await this.ask('/v1/org/orca/chat-names', {
      headers: { accept: 'application/json', cookie: `crm_token=${token}` }
    })
    if (!response?.ok) {
      await response?.body?.cancel()
      if (response?.status === 401 || response?.status === 403) {
        return { problem: 'ended' }
      }
      return { problem: response?.status === 404 ? 'not-set-up' : 'offline' }
    }
    const list = parseCrmChatNames(await response.json().catch(() => null))
    return list ? { list } : { problem: 'offline' }
  }

  private async ask(path: string, init: RequestInit): Promise<Response | null> {
    try {
      return await fetch(`${this.crmUrl()}${path}`, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    } catch {
      return null
    }
  }
}

import { createHash } from 'node:crypto'
import { z } from 'zod'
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

/** This computer's own sending key, or why the CRM did not give one. */
export type SendingKey = { code: string } | { problem: ChatNamesProblem }

/** What the service needs to send for the signed-in account. */
export type SignedInAccount = {
  /** Changes with every sign-in and sign-out. */
  turn: number
  /** A hash of the CRM and the account; null when the CRM named no account. */
  accountKey: string | null
}

const Csrf = z.object({ csrfToken: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/) })
const Code = z.object({ code: z.string().regex(/^[A-Za-z0-9._-]{16,160}$/) })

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

function accountKey(crm: string, body: unknown): string | null {
  const id = (body as { user?: { id?: unknown } } | null)?.user?.id
  return typeof id === 'string' && id
    ? createHash('sha256').update(`${crm}|${id}`).digest('hex')
    : null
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

/** The owner's own CRM sign-in, for their chat names and nothing else: the only CRM routes asked
 *  with it are the login, the chat-names list, and the CSRF token and one-time code that give this
 *  computer its sending key. The password is used for one request and dropped. The session, the key
 *  and the list live in this process's memory only, so a restart signs out and stops sending. */
export class ChatNamesSignIn {
  private session: {
    token: string
    accountKey: string | null
    key: string | null
    copy: SignedInCopy
  } | null = null
  private refused = false
  /** Counts sign-ins and sign-outs, so a slow answer cannot bring an ended session back. */
  private turn = 0

  constructor(
    private readonly crmUrl: () => string = chatNamesCrmUrl,
    private readonly now: () => number = Date.now
  ) {}

  /** The one CRM this sign-in talks to; its key is sent nowhere else. */
  crmAddress(): string {
    return this.crmUrl()
  }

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
    const body = await login.json().catch(() => null)
    const name = accountName(body) ?? username
    const account = accountKey(this.crmUrl(), body)
    if (!token) {
      // A proxy or sign-in page answering in the CRM's place.
      return 'offline'
    }
    const answer = await this.list(token)
    if (turn !== this.turn) {
      return null
    }
    if ('list' in answer) {
      const copy = { ...answer.list, name, readAt: this.time(), problem: null }
      this.session = { token, accountKey: account, key: null, copy }
      return null
    }
    if (answer.problem === 'ended') {
      return 'not-allowed'
    }
    const copy = { computers: [], chats: [], name, readAt: null, problem: answer.problem }
    this.session = { token, accountKey: account, key: null, copy }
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

  /** Who is signed in, for sending; null while signed out. */
  account(): SignedInAccount | null {
    return this.session ? { turn: this.turn, accountKey: this.session.accountKey } : null
  }

  /** The key this computer sends with, made once per sign-in by the CRM's own one-time-code route. */
  async sendingKey(): Promise<SendingKey | null> {
    const session = this.session
    if (!session) {
      return null
    }
    if (session.key) {
      return { code: session.key }
    }
    const turn = this.turn
    const cookie = `crm_token=${session.token}`
    const csrf = await this.answerOf(
      await this.ask('/v1/auth/csrf-token', { headers: { accept: 'application/json', cookie } }),
      Csrf
    )
    if (turn !== this.turn) {
      return null
    }
    if ('problem' in csrf) {
      return csrf
    }
    const { csrfToken } = csrf.value
    const made = await this.answerOf(
      await this.ask('/v1/org/orca/chat-names/computers', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          cookie: `${cookie}; crm_csrf=${csrfToken}`,
          'x-csrf-token': csrfToken
        }
      }),
      Code
    )
    if (turn !== this.turn) {
      return null
    }
    if ('problem' in made) {
      return made
    }
    session.key = made.value.code
    return { code: session.key }
  }

  /** The list the CRM answered a send with: newer than the last read. */
  sent(turn: number, list: CrmChatNames): void {
    if (this.session && turn === this.turn) {
      this.session.copy = { ...this.session.copy, ...list, readAt: this.time(), problem: null }
    }
  }

  private async answerOf<T>(
    response: Response | null,
    shape: z.ZodType<T>
  ): Promise<{ value: T } | { problem: ChatNamesProblem }> {
    if (!response?.ok) {
      await response?.body?.cancel()
      const status = response?.status
      if (status === 409) {
        return { problem: 'too-many-computers' }
      }
      if (status === 404 || status === 503) {
        return { problem: 'not-set-up' }
      }
      // An ended session shows on the next read of the list, which signs out.
      return { problem: status === 401 || status === 403 ? 'refused' : 'offline' }
    }
    const parsed = shape.safeParse(await response.json().catch(() => null))
    return parsed.success ? { value: parsed.data } : { problem: 'offline' }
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

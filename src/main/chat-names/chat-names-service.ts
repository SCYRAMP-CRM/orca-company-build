import type {
  ChatNameEntry,
  ChatNamesProblem,
  ChatNamesSignInAnswer,
  ChatNamesSignedInSending,
  ChatNamesStatus
} from '../../shared/chat-names/chat-names-contract'
import {
  ChatNamesCrmError,
  chatNamesCrmUrl,
  disconnectFromCrm,
  sendChatNames
} from './chat-names-crm'
import {
  readChatNamesState,
  readSendingAccount,
  removeChatNamesState,
  writeChatNamesState,
  type ChatNamesWrite,
  type ChatNamesState
} from './chat-names-state-file'
import type { ChatNamesSignIn } from './chat-names-sign-in'
import { readComputerAddresses, writeComputerAddress } from './computer-addresses-file'
import { computerName, readOrCreateComputerId } from './computer-identity'

/** How often this computer looks at its chats. */
export const CHECK_EVERY_MS = 15_000
/** With nothing new here it still asks this often, to see the other computers' changes. */
export const ASK_EVERY_MS = 60_000
/** Right after a start the chats are still being restored; an early list would be short. */
export const FIRST_CHECK_MS = 30_000

export type ChatNamesSource = () => Promise<ChatNameEntry[]>

function withoutFloor(chat: ChatNameEntry): ChatNameEntry {
  const { projectName: _projectName, ...rest } = chat
  return rest
}

/** Keeps the CRM's rows for this computer equal to its chats, and this computer's copy of
 *  every one of its person's chats. Nothing runs until a code is entered or its person signs in. */
export class ChatNamesService {
  private timer: ReturnType<typeof setTimeout> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private lastSent: { key: string; at: number } | null = null
  private stopped = false
  /** The last send by sign-in, and why it did not go through. */
  private signedInSend: {
    turn: number
    key: string
    at: number
    problem: ChatNamesProblem | null
  } | null = null
  /** Set when the CRM refused a send that carried project names (a backend from before item 77): this
   *  run then sends names without them, so the list keeps working. */
  private withoutProjectNames = false

  constructor(
    private readonly userDataPath: string,
    private readonly source: ChatNamesSource,
    private readonly persist: ChatNamesWrite,
    private readonly crmUrl: () => string = chatNamesCrmUrl,
    private readonly now: () => number = Date.now,
    /** The person's own CRM sign-in. Null where this Orca offers none. */
    private readonly crmSignIn: ChatNamesSignIn | null = null
  ) {}

  start(): void {
    this.stopped = false
    this.schedule(FIRST_CHECK_MS)
  }

  stop(): void {
    this.stopped = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.crmSignIn?.signOut()
  }

  async status(): Promise<ChatNamesStatus> {
    const signedIn = this.crmSignIn?.copy()
    if (signedIn) {
      const account = this.crmSignIn?.account()
      const sending = await this.signedInSending(account?.accountKey ?? null)
      const sendProblem =
        sending === 'this-account' && this.signedInSend?.turn === account?.turn
          ? (this.signedInSend?.problem ?? null)
          : null
      return {
        connected: true,
        thisDeviceId: await readOrCreateComputerId(this.userDataPath),
        thisComputerName: computerName(),
        lastSentAt: signedIn.readAt,
        problem: signedIn.problem ?? sendProblem,
        computers: signedIn.computers,
        chats: signedIn.chats,
        addresses: await readComputerAddresses(this.userDataPath),
        signIn: { name: signedIn.name, sending }
      }
    }
    const state = await readChatNamesState(this.userDataPath)
    const status: ChatNamesStatus = {
      connected: state !== null && state.problem !== 'disconnected',
      thisDeviceId: state ? await readOrCreateComputerId(this.userDataPath) : null,
      thisComputerName: computerName(),
      lastSentAt: state?.lastSentAt ?? null,
      problem: state?.problem ?? null,
      computers: state?.computers ?? [],
      chats: state?.chats ?? [],
      addresses: await readComputerAddresses(this.userDataPath)
    }
    if (!this.crmSignIn) {
      return status
    }
    const ended = this.crmSignIn.ended()
    return {
      ...status,
      problem: ended ? 'signed-out' : status.problem,
      signIn: { name: null }
    }
  }

  async signIn(username: string, password: string): Promise<ChatNamesSignInAnswer> {
    const failure = this.crmSignIn ? await this.crmSignIn.signIn(username, password) : 'not-allowed'
    if (!failure) {
      // Not awaited: the answer to the sign-in must not wait for the first send.
      void this.check().catch((error) =>
        console.warn('[chat-names] check failed:', (error as Error).message)
      )
    }
    return { failure, status: await this.status() }
  }

  signOut(): Promise<ChatNamesStatus> {
    this.crmSignIn?.signOut()
    return this.status()
  }

  /** Saves where another computer's Orca opens (`null` forgets it). Nothing is sent to the CRM. */
  setComputerAddress(deviceId: string, address: string | null): Promise<ChatNamesStatus> {
    return this.inTurn(async () => {
      if (!(await writeComputerAddress(this.persist, this.userDataPath, deviceId, address))) {
        throw new Error('That is not a web address')
      }
      return this.status()
    })
  }

  connect(code: string): Promise<ChatNamesStatus> {
    return this.inTurn(async () => {
      await writeChatNamesState(this.persist, this.userDataPath, {
        code,
        crm: this.crmUrl(),
        lastSentAt: null,
        problem: null,
        computers: [],
        chats: []
      })
      this.lastSent = null
      await this.send()
      this.schedule(CHECK_EVERY_MS)
      return this.status()
    })
  }

  /** Forgets the key and the copy here, and asks the CRM to remove this computer's names. */
  disconnect(): Promise<ChatNamesStatus> {
    return this.inTurn(async () => {
      const state = await readChatNamesState(this.userDataPath)
      if (state && state.problem !== 'disconnected') {
        try {
          await disconnectFromCrm(this.crmUrl(), state.code)
        } catch (error) {
          // A refused key has nothing left to remove; anything else must be tried again.
          if (!(error instanceof ChatNamesCrmError && error.problem === 'disconnected')) {
            const problem = error instanceof ChatNamesCrmError ? error.problem : 'offline'
            await writeChatNamesState(this.persist, this.userDataPath, { ...state, problem })
            return this.status()
          }
        }
      }
      await removeChatNamesState(this.userDataPath)
      this.lastSent = null
      return this.status()
    })
  }

  /** One look at the chats; sends when they changed, after a failure, or to hear the others. A signed-in
   *  person's list is read on the same round, and this computer's names are sent to their account. */
  check(): Promise<void> {
    return this.inTurn(async () => {
      // Read first: an ended session must not send.
      await this.crmSignIn?.read()
      await this.send()
      await this.sendSignedIn()
    })
  }

  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run)
    this.queue = next.catch(() => {})
    return next
  }

  private schedule(delay: number): void {
    if (this.stopped) {
      return
    }
    if (this.timer) {
      clearTimeout(this.timer)
    }
    this.timer = setTimeout(() => {
      void this.check()
        .catch((error) => console.warn('[chat-names] check failed:', (error as Error).message))
        .finally(() => this.schedule(CHECK_EVERY_MS))
    }, delay)
    this.timer.unref?.()
  }

  private async send(): Promise<void> {
    const state = await readChatNamesState(this.userDataPath)
    if (!state || state.problem === 'disconnected') {
      return
    }
    const chats = await this.chatsToSend()
    const key = JSON.stringify(chats)
    if (
      !state.problem &&
      this.lastSent?.key === key &&
      this.now() - this.lastSent.at < ASK_EVERY_MS
    ) {
      return
    }
    let next: ChatNamesState
    try {
      const deviceId = await readOrCreateComputerId(this.userDataPath)
      const answer = await this.sendNames(this.crmUrl(), state.code, deviceId, chats)
      this.lastSent = { key, at: this.now() }
      next = {
        ...state,
        ...answer,
        problem: null,
        lastSentAt: new Date(this.now()).toISOString()
      }
    } catch (error) {
      const problem: ChatNamesProblem =
        error instanceof ChatNamesCrmError ? error.problem : 'offline'
      next = { ...state, problem }
    }
    await writeChatNamesState(this.persist, this.userDataPath, next)
  }

  private async chatsToSend(): Promise<ChatNameEntry[]> {
    const chats = await this.source()
    return this.withoutProjectNames ? chats.map(withoutFloor) : chats
  }

  private async sendNames(
    crm: string,
    code: string,
    deviceId: string,
    chats: ChatNameEntry[]
  ): ReturnType<typeof sendChatNames> {
    const send = (list: ChatNameEntry[]): ReturnType<typeof sendChatNames> =>
      sendChatNames(crm, code, { deviceId, computerName: computerName(), chats: list })
    try {
      return await send(chats)
    } catch (error) {
      if (
        !(error instanceof ChatNamesCrmError && error.problem === 'refused') ||
        chats.every((chat) => !chat.projectName)
      ) {
        throw error
      }
      // A backend from before item 77 refuses the field it does not know: send the names without it.
      const answer = await send(chats.map(withoutFloor))
      this.withoutProjectNames = true
      return answer
    }
  }

  private async signedInSending(accountKey: string | null): Promise<ChatNamesSignedInSending> {
    const state = await readChatNamesState(this.userDataPath)
    if (state && state.problem !== 'disconnected') {
      return 'by-code'
    }
    // An unreadable record counts as another account's.
    const bound = await readSendingAccount(this.userDataPath).catch(() => '')
    // Why: the chats here are the first account's. Sending them for another would show one
    // person's chat names on another person's computers.
    return accountKey && (bound === null || bound === accountKey) ? 'this-account' : 'other-account'
  }

  /** Sends this computer's names to the signed-in account, with a key held in memory only. */
  private async sendSignedIn(): Promise<void> {
    const signIn = this.crmSignIn
    const account = signIn?.account()
    if (!signIn || !account?.accountKey) {
      return
    }
    if ((await this.signedInSending(account.accountKey)) !== 'this-account') {
      return
    }
    const last = this.signedInSend?.turn === account.turn ? this.signedInSend : null
    // A removed or refused computer stays stopped until its person signs in again.
    if (last?.problem === 'disconnected') {
      return
    }
    const chats = await this.chatsToSend()
    const key = JSON.stringify(chats)
    const recent = last !== null && this.now() - last.at < ASK_EVERY_MS
    // A CRM that cannot be reached is tried every round; a refusal once a minute.
    if (recent && (last.problem ? last.problem !== 'offline' : last.key === key)) {
      return
    }
    const sendingKey = await signIn.sendingKey()
    if (!sendingKey) {
      return
    }
    const attempt = { turn: account.turn, key, at: this.now() }
    if ('problem' in sendingKey) {
      this.signedInSend = { ...attempt, problem: sendingKey.problem }
      return
    }
    const deviceId = await readOrCreateComputerId(this.userDataPath)
    if ((await readSendingAccount(this.userDataPath)) === null) {
      await this.persist(this.userDataPath, 'account', { accountKey: account.accountKey })
    }
    // Signed out, or signed in again, while the above was on its way: send nothing.
    if (signIn.account()?.turn !== account.turn) {
      return
    }
    try {
      const answer = await this.sendNames(signIn.crmAddress(), sendingKey.code, deviceId, chats)
      signIn.sent(account.turn, answer)
      this.signedInSend = { ...attempt, problem: null }
    } catch (error) {
      const problem: ChatNamesProblem =
        error instanceof ChatNamesCrmError ? error.problem : 'offline'
      this.signedInSend = { ...attempt, problem }
    }
  }
}

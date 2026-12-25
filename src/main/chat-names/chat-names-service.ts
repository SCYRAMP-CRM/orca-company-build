import type {
  ChatNameEntry,
  ChatNamesProblem,
  ChatNamesSignInAnswer,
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
 *  everyone of its person's chats. Nothing runs until a code is entered or its person signs in. */
export class ChatNamesService {
  private timer: ReturnType<typeof setTimeout> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private lastSent: { key: string; at: number } | null = null
  private stopped = false
  /** Set when the CRM refused a send that carried project names (a backend from before item 77): this
   *  run then sends names without them, so the list keeps working. */
  private withoutProjectNames = false

  constructor(
    private readonly userDataPath: string,
    private readonly source: ChatNamesSource,
    private readonly persist: ChatNamesWrite,
    private readonly crmUrl: () => string = chatNamesCrmUrl,
    private readonly now: () => number = Date.now,
    /** The person's own CRM sign-in, which only reads. Null where this Orca offers none. */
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
      return {
        connected: true,
        thisDeviceId: await readOrCreateComputerId(this.userDataPath),
        thisComputerName: computerName(),
        lastSentAt: signedIn.readAt,
        problem: signedIn.problem,
        computers: signedIn.computers,
        chats: signedIn.chats,
        addresses: await readComputerAddresses(this.userDataPath),
        signIn: { name: signedIn.name }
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
   *  person's list is read on the same round. */
  check(): Promise<void> {
    return this.inTurn(async () => {
      await this.crmSignIn?.read()
      await this.send()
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
    const chats = (await this.source()).map((chat) =>
      this.withoutProjectNames ? withoutFloor(chat) : chat
    )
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
      const send = async (list: ChatNameEntry[]): ReturnType<typeof sendChatNames> =>
        sendChatNames(this.crmUrl(), state.code, {
          deviceId: await readOrCreateComputerId(this.userDataPath),
          computerName: computerName(),
          chats: list
        })
      let answer: Awaited<ReturnType<typeof sendChatNames>>
      try {
        answer = await send(chats)
      } catch (error) {
        if (
          !(error instanceof ChatNamesCrmError && error.problem === 'refused') ||
          chats.every((chat) => !chat.projectName)
        ) {
          throw error
        }
        // A backend from before item 77 refuses the field it does not know: send the names without it.
        answer = await send(chats.map(withoutFloor))
        this.withoutProjectNames = true
      }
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
}

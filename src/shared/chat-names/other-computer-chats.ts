import type { ChatNamesStatus } from './chat-names-contract'

/** A computer that last told the CRM about itself this recently is taken to be running. */
export const COMPUTER_FRESH_MS = 3 * 60_000

/** open: its address answers, so its live chat can be opened there. offline: nothing answers; the
 *  row is greyed and cannot be opened. no-address: it looks like it is running, but this browser was
 *  never told where to open it. checking: the first answer is still on its way. */
export type OtherComputerChatState = 'open' | 'offline' | 'no-address' | 'checking'

export type OtherComputerChat = {
  key: string
  chatId: string
  chatName: string
  workspaceName: string
  /** The project the chat sat in on its own computer, by display name; null from an older computer. */
  projectName: string | null
  deviceId: string
  /** The name the computer calls itself, shown as the row's tag. */
  computerName: string
  lastActiveAt: string | null
  state: OtherComputerChatState
  /** Where that computer's Orca opens; null until the owner saves it. */
  address: string | null
}

export type OtherComputerGroup = {
  deviceId: string
  computerName: string
  address: string | null
  state: OtherComputerChatState
  lastSyncAt: string | null
}

const time = (value: string | null | undefined): number => {
  const parsed = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY
}

function computerState(args: {
  address: string | null
  reachable: boolean | undefined
  lastSyncAt: string | null
  now: number
}): OtherComputerChatState {
  if (args.address) {
    return args.reachable === undefined ? 'checking' : args.reachable ? 'open' : 'offline'
  }
  return args.now - time(args.lastSyncAt) <= COMPUTER_FRESH_MS ? 'no-address' : 'offline'
}

/** The chats of the owner's other computers, from this computer's copy of the CRM list, newest
 *  first. Nothing here needs the other computer to be running. `reachable` holds what the
 *  browser found when it tried each computer's saved address. */
export function otherComputerChats(args: {
  status: ChatNamesStatus
  reachable: Readonly<Record<string, boolean | undefined>>
  now: number
}): { chats: OtherComputerChat[]; computers: OtherComputerGroup[] } {
  const { status } = args
  const addresses = status.addresses ?? {}
  const groups = new Map<string, OtherComputerGroup>()
  const group = (deviceId: string, name: string, lastSyncAt: string | null): OtherComputerGroup => {
    const known = groups.get(deviceId)
    if (known) {
      return known
    }
    const address = addresses[deviceId] ?? null
    const created: OtherComputerGroup = {
      deviceId,
      computerName: name,
      address,
      lastSyncAt,
      state: computerState({
        address,
        reachable: args.reachable[deviceId],
        lastSyncAt,
        now: args.now
      })
    }
    groups.set(deviceId, created)
    return created
  }
  for (const computer of status.computers) {
    if (computer.deviceId !== status.thisDeviceId) {
      group(computer.deviceId, computer.name, computer.lastSyncAt)
    }
  }
  const chats: OtherComputerChat[] = []
  for (const chat of status.chats) {
    if (chat.deviceId === status.thisDeviceId) {
      continue
    }
    const owner = group(chat.deviceId, chat.computerName, null)
    chats.push({
      key: `${chat.deviceId}:${chat.chatId}`,
      chatId: chat.chatId,
      chatName: chat.chatName,
      workspaceName: chat.workspaceName,
      projectName: chat.projectName?.trim() ? chat.projectName.trim() : null,
      deviceId: chat.deviceId,
      computerName: owner.computerName,
      lastActiveAt: chat.lastActiveAt,
      state: owner.state,
      address: owner.address
    })
  }
  chats.sort((a, b) => time(b.lastActiveAt) - time(a.lastActiveAt) || a.key.localeCompare(b.key))
  return { chats, computers: [...groups.values()] }
}

/** How a project name is compared with another. Decided here, once: spaces at the ends and doubled spaces
 *  do not count, upper and lower case do not count, and look-alike forms of a character (full-width
 *  letters, a combined or a split accent) are one. Anything else is a different project: "App" and "App 2"
 *  are two, so are "my-app" and "my_app". */
export function projectNameKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en')
}

export type OtherComputerChatPlacement = {
  /** By projectNameKey: the chats that go inside that project of this computer's list, newest first. */
  inProjects: Map<string, OtherComputerChat[]>
  /** No project name at all (an older computer, or a send from before the column): the block, as before. */
  withoutProject: OtherComputerChat[]
  /** A project name this computer has no project of: the block, grouped under the name they came with.
   *  Newest group first; the name is spelled as the group's newest chat spells it. */
  otherProjects: { key: string; projectName: string; chats: OtherComputerChat[] }[]
}

/** Splits the other computers' chats (newest first, as otherComputerChats gives them) by where they go.
 *  `localProjects` are the names of the projects this computer's list shows; two of them with the same name
 *  (after projectNameKey) are one place, and the list puts the chats under the first. */
export function placeOtherComputerChats(
  chats: readonly OtherComputerChat[],
  localFloors: Iterable<string>
): OtherComputerChatPlacement {
  const local = new Set<string>()
  for (const name of localFloors) {
    const key = projectNameKey(name)
    if (key) {
      local.add(key)
    }
  }
  const inFloors = new Map<string, OtherComputerChat[]>()
  const withoutFloor: OtherComputerChat[] = []
  const others = new Map<string, { key: string; projectName: string; chats: OtherComputerChat[] }>()
  for (const chat of chats) {
    const key = chat.projectName ? projectNameKey(chat.projectName) : ''
    if (!chat.projectName || !key) {
      withoutFloor.push(chat)
    } else if (local.has(key)) {
      const list = inFloors.get(key) ?? []
      list.push(chat)
      inFloors.set(key, list)
    } else {
      const group = others.get(key) ?? { key, projectName: chat.projectName, chats: [] }
      group.chats.push(chat)
      others.set(key, group)
    }
  }
  // Map order is the order of each group's newest chat, because the chats arrive newest first.
  return { inProjects: inFloors, withoutProject: withoutFloor, otherProjects: [...others.values()] }
}

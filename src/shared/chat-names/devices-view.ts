import {
  projectNameKey,
  type OtherComputerChat,
  type OtherComputerChatState,
  type OtherComputerGroup
} from './other-computer-chats'
import { groupByWorkspace, type OtherComputerWorkspace } from './other-computer-tree'

/** The two ways the left-hand chat list can be arranged. Same chats either way. */
export type ChatListView = 'projects' | 'devices'

export const DEFAULT_CHAT_LIST_VIEW: ChatListView = 'projects'

/** Anything this browser stored that is not exactly one of the two views reads as the default. */
export function parseChatListView(raw: unknown): ChatListView {
  return raw === 'devices' || raw === 'projects' ? raw : DEFAULT_CHAT_LIST_VIEW
}

/** One project of one device, with that device's threads in it. */
export type DeviceFloor = {
  /** Unique inside its device; the project name compared the way the list compares them. */
  key: string
  /** The name as the newest thread spells it; null when the computer sent no project name. */
  projectName: string | null
  chats: OtherComputerChat[]
  /** The same chats by workspace, the workspace with the newest chat first. */
  workspaces: OtherComputerWorkspace[]
  lastActiveAt: string | null
}

export type DeviceSection = {
  deviceId: string
  computerName: string
  /** True for the computer this page runs on. Its threads are drawn from the live list, not from here. */
  thisPc: boolean
  state: OtherComputerChatState | 'this-pc'
  address: string | null
  lastActiveAt: string | null
  chatCount: number
  /** Newest project first; the group with no project name last. Always empty for this computer. */
  projects: DeviceFloor[]
}

const time = (value: string | null | undefined): number => {
  const parsed = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY
}

const NO_PROJECT_KEY = '\u0000no-project'

/** Devices view: Device, then Project, then Thread. This computer first, then the other computers by the
 *  newest thing each did (a computer that has no thread yet by when it last reached the CRM). A project
 *  name that two computers share is two groups, one under each computer. A thread with no project name
 *  goes in one "no project name" group of its computer, after that computer's projects. Pure: the
 *  caller passes what the other-computers model already worked out. */
export function groupChatsByDevice(args: {
  thisDeviceId: string | null
  thisComputerName: string
  chats: readonly OtherComputerChat[]
  computers: readonly OtherComputerGroup[]
}): DeviceSection[] {
  const sections = new Map<string, DeviceSection>()
  const byFloor = new Map<string, Map<string, DeviceFloor>>()
  const open = (computer: OtherComputerGroup): DeviceSection => {
    const known = sections.get(computer.deviceId)
    if (known) {
      return known
    }
    const created: DeviceSection = {
      deviceId: computer.deviceId,
      computerName: computer.computerName,
      thisPc: false,
      state: computer.state,
      address: computer.address,
      lastActiveAt: null,
      chatCount: 0,
      projects: []
    }
    sections.set(computer.deviceId, created)
    byFloor.set(computer.deviceId, new Map())
    return created
  }
  for (const computer of args.computers) {
    if (computer.deviceId !== args.thisDeviceId) {
      open(computer)
    }
  }
  const syncedAt = new Map(
    args.computers.map((computer) => [computer.deviceId, computer.lastSyncAt])
  )
  for (const chat of args.chats) {
    if (chat.deviceId === args.thisDeviceId) {
      continue
    }
    const section =
      sections.get(chat.deviceId) ??
      open({
        deviceId: chat.deviceId,
        computerName: chat.computerName,
        address: chat.address,
        state: chat.state,
        lastSyncAt: null
      })
    const floors = byFloor.get(section.deviceId) ?? new Map<string, DeviceFloor>()
    const key = chat.projectName
      ? projectNameKey(chat.projectName) || NO_PROJECT_KEY
      : NO_PROJECT_KEY
    let floor = floors.get(key)
    if (!floor) {
      floor = {
        key: key === NO_PROJECT_KEY ? 'no-project' : key,
        projectName: key === NO_PROJECT_KEY ? null : (chat.projectName?.trim() ?? null),
        chats: [],
        workspaces: [],
        lastActiveAt: null
      }
      floors.set(key, floor)
      section.projects.push(floor)
    }
    floor.chats.push(chat)
    section.chatCount += 1
  }
  const byNewest = (a: OtherComputerChat, b: OtherComputerChat): number =>
    time(b.lastActiveAt) - time(a.lastActiveAt) || a.key.localeCompare(b.key)
  for (const section of sections.values()) {
    for (const floor of section.projects) {
      floor.chats.sort(byNewest)
      floor.workspaces = groupByWorkspace(floor.chats)
      floor.lastActiveAt = floor.chats[0]?.lastActiveAt ?? null
      // The spelling of the newest thread names the group.
      if (floor.projectName !== null) {
        floor.projectName = floor.chats[0]?.projectName?.trim() || floor.projectName
      }
    }
    section.projects.sort((a, b) => {
      if ((a.projectName === null) !== (b.projectName === null)) {
        return a.projectName === null ? 1 : -1
      }
      return time(b.lastActiveAt) - time(a.lastActiveAt) || a.key.localeCompare(b.key)
    })
    section.lastActiveAt = section.projects.reduce<string | null>(
      (best, floor) => (time(floor.lastActiveAt) > time(best) ? floor.lastActiveAt : best),
      null
    )
  }
  const activity = (section: DeviceSection): number =>
    Math.max(time(section.lastActiveAt), time(syncedAt.get(section.deviceId)))
  const others = [...sections.values()].sort(
    (a, b) => activity(b) - activity(a) || a.computerName.localeCompare(b.computerName)
  )
  const thisPc: DeviceSection = {
    deviceId: args.thisDeviceId ?? 'this-pc',
    computerName: args.thisComputerName,
    thisPc: true,
    state: 'this-pc',
    address: null,
    lastActiveAt: null,
    chatCount: 0,
    projects: []
  }
  return [thisPc, ...others]
}

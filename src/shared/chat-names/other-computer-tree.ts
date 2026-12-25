import { projectNameKey, type OtherComputerChat } from './other-computer-chats'

/** The Floor that holds every agent's home workspace (botsFloorGroupId on the computer that sends). */
const BOTS_FLOOR_KEY = projectNameKey('Bots')

/** A chat of an agent's home, which that computer lists under Agents and not under a Floor. */
export function isAgentChat(chat: OtherComputerChat): boolean {
  return chat.projectName !== null && projectNameKey(chat.projectName) === BOTS_FLOOR_KEY
}

/** One workspace of one computer with its chats. For an agent's home the name is the agent's. */
export type OtherComputerWorkspace = {
  key: string
  name: string
  computerName: string
  chats: OtherComputerChat[]
}

/** Groups chats by computer and workspace name, keeping the order the chats arrive in. */
export function groupByWorkspace(chats: readonly OtherComputerChat[]): OtherComputerWorkspace[] {
  const groups = new Map<string, OtherComputerWorkspace>()
  for (const chat of chats) {
    const key = `${chat.deviceId}:${chat.workspaceName}`
    let group = groups.get(key)
    if (!group) {
      group = { key, name: chat.workspaceName, computerName: chat.computerName, chats: [] }
      groups.set(key, group)
    }
    group.chats.push(chat)
  }
  return [...groups.values()]
}

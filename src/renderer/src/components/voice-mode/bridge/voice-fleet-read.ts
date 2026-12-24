import type { VoiceChatRef } from '../contracts'
import type { Bot } from '../../../../../shared/bot-types'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'

export const MAX_FLEET_BOTS = 8
const READ_DEADLINE_MS = 2_500

export function callerHasListedBot(
  caller: VoiceChatRef,
  listed: readonly Pick<Bot, 'hostId' | 'chatSessionId' | 'folderWorkspaceId'>[]
): boolean {
  const callerHost = getRuntimeTargetHostId(caller.target)
  return listed.some(
    (bot) =>
      bot.hostId === callerHost &&
      (bot.chatSessionId === caller.sessionId ||
        folderWorkspaceKey(bot.folderWorkspaceId) === caller.worktreeId)
  )
}

export async function beforeFleetDeadline<T>(read: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), READ_DEADLINE_MS)
  })
  return Promise.race([read, deadline]).finally(() => clearTimeout(timer))
}

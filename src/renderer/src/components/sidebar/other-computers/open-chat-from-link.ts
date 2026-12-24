import { useEffect } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { translate } from '@/i18n/i18n'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { locateChatNamesChat } from '@/web/routes/web-chat-names-client'
import {
  isOrcaSessionId,
  type OrcaSessionId
} from '../../../../../shared/agent-session/identity/orca-session-address'

export const OPEN_CHAT_PARAM = 'openChat'

/** The chat a link asks for: `?openChat=<Orca session id>` on this computer's own Orca page, as the other
 *  computers' lists make it. Anything that is not an Orca session id is ignored. */
export function chatIdFromLocation(search: string): OrcaSessionId | null {
  const value = new URLSearchParams(search).get(OPEN_CHAT_PARAM)
  return value && isOrcaSessionId(value) ? value : null
}

/** Opens that chat's workspace, the same way pressing its card in the list does. */
async function openChat(chatId: OrcaSessionId): Promise<void> {
  try {
    const { workspaceId } = await locateChatNamesChat(chatId)
    if (workspaceId && activateAndRevealWorkspace(workspaceId)) {
      return
    }
    console.warn('[open-chat-link] no workspace to open')
  } catch (error) {
    // Falls through: the chat is not on this computer (any more).
    console.warn('[open-chat-link] lookup failed', (error as Error).message)
  }
  toast.info(
    translate(
      'web.otherComputers.chatNotHere',
      'That chat is not open on this computer. Pick it from the list.'
    )
  )
}

/** Opens the chat a link names, once this page has its workspaces, then takes the request out of the
 *  address bar so a reload does not open it again. */
export function useOpenChatFromLink(): void {
  useEffect(() => {
    const chatId = chatIdFromLocation(window.location.search)
    if (!chatId) {
      return
    }
    const url = new URL(window.location.href)
    url.searchParams.delete(OPEN_CHAT_PARAM)
    window.history.replaceState(window.history.state, '', url)
    const open = (): void => void openChat(chatId)
    if (useAppStore.getState().startupWorktreeRefreshCompleted) {
      open()
      return
    }
    const stop = useAppStore.subscribe((state) => {
      if (state.startupWorktreeRefreshCompleted) {
        stop()
        open()
      }
    })
    return stop
  }, [])
}

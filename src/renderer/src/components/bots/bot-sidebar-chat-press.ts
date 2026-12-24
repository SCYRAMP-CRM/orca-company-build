import type { RefObject } from 'react'
import type { BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import { NO_HOME_CHAT_ID } from '../../../../shared/bots/bot-chat-tree-homes'

export type SidebarChatPress = { detail: number; repeat?: boolean; nativeEvent?: Event }

/** WebView can count taps on different rows as a double click when the list scrolls. */
export function acceptSidebarChatPress(
  lastTouchRow: RefObject<string | null>,
  chat: Pick<BotChatTreeChat, 'origin' | 'chatId'>,
  event: SidebarChatPress
): boolean {
  if (event.repeat) {
    return false
  }
  const native = event.nativeEvent
  if (!native || !('pointerType' in native) || native.pointerType !== 'touch') {
    return event.detail <= 1
  }
  // The first tap can replace the Home placeholder before the second tap arrives.
  const row = chat.origin === 'home' ? NO_HOME_CHAT_ID : chat.chatId
  const previous = lastTouchRow.current
  lastTouchRow.current = row
  return event.detail <= 1 || (previous !== null && previous !== row)
}

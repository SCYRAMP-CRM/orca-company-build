import { useOpenChatFromLink } from './open-chat-from-link'

/** Mounted once beside the app: opens the chat a link from another computer's list asks for. */
export function OpenChatFromLink(): null {
  useOpenChatFromLink()
  return null
}

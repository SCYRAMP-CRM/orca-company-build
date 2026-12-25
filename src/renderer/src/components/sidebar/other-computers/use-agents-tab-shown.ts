import { useBotsEnabled } from '@/lib/bot-catalog'
import { useAppStore } from '@/store/index'

/** Whether the sidebar has its Agents tab, where the other computers' agent chats then belong. */
export function useAgentsTabShown(): boolean {
  const botsEnabled = useBotsEnabled()
  const body = useAppStore((s) => s.sidebarBody)
  return botsEnabled && body !== 'agents'
}

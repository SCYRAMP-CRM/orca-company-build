import React from 'react'
import { Monitor } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useThisComputerName } from './chat-names-store'

/** The device a thread belongs to, under its card in the left-hand list. Every thread in this list
 *  runs on this computer, so every card names this computer; the other computers' threads name theirs. */
export function DeviceTag(): React.JSX.Element | null {
  const name = useThisComputerName()
  if (!name || !isWebClientLocation()) {
    return null
  }
  return (
    <div
      data-device-tag=""
      className="flex min-w-0 items-center gap-1 px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-worktree-sidebar-foreground/55"
    >
      <Monitor aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{name}</span>
    </div>
  )
}

// The account names behind an issue's label: the viewer's own sign-in, or the person who shared the bot.
import { useCallback } from 'react'
import {
  sharedBotHostOf,
  useSharedBotHosts
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { useAppStore } from '@/store'
import { useCrmBrowserProfile } from '@/web/routes/crm-profile-store'
import type { Bot } from '../../../../../shared/bot-types'
import { shortPersonName, type IssueOwner } from './bot-issue-creator'

/** The signed-in account's first name: the CRM sign-in in the browser, else the Orca account. */
export function useViewerName(): string | null {
  const crm = useCrmBrowserProfile()
  const cloud = useAppStore((s) =>
    s.orcaProfileAuthStatus?.state === 'connected' ? s.orcaProfileAuthStatus.cloud : undefined
  )
  return shortPersonName(crm ? crm.displayName : cloud?.displayName?.trim() || cloud?.email)
}

/** Whose a bot is: the sharer's on a bot shared with this viewer, else the viewer's own. */
export function useBotOwnerOf(): (bot: Pick<Bot, 'hostId' | 'shareViewer'>) => IssueOwner {
  const viewerName = useViewerName()
  // A browser signed in as a teammate the owner shares chats with is not the owner.
  const viewerIsOwner = useCrmBrowserProfile()?.devAccess?.owner !== false
  const shared = useSharedBotHosts()
  return useCallback(
    (bot) => {
      const share = shared.length > 0 ? sharedBotHostOf(bot.hostId) : null
      if (bot.shareViewer || share) {
        const theirs = bot.shareViewer?.ownerName ?? share?.ownerName
        return { name: shortPersonName(theirs), yours: false }
      }
      return viewerIsOwner ? { name: viewerName, yours: true } : { name: null, yours: false }
    },
    [shared, viewerName, viewerIsOwner]
  )
}

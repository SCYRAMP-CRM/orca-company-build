import type { Translate } from '@/i18n/use-translate'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { chatFoldSummary } from '../../../../shared/bots/bot-chat-tree'
import type { BotSidebarChatTrailing } from '../../../../shared/bots/bot-sidebar-tree'
export function trailingText(
  t: Translate,
  trailing: BotSidebarChatTrailing | null,
  intlLocale: string
): string | null {
  if (!trailing) {
    return null
  }
  return trailing.kind === 'summary'
    ? chatFoldSummary(t, trailing.counts)
    : formatUiShortTimeAgo(trailing.at, intlLocale)
}

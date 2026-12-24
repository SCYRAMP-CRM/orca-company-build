// Ctrl+L: the Lead Bot's list, every bot's work, from any chat or page, without opening its chat.
import { useMemo } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import { isNamedLeadBot } from '../../../../../shared/bots/lead-bot'
import { AllBotItems, useLeadBotMembers } from '../BotLeadItemsPanel'
import { closeIssuesPanel } from './issues-panel-state'
import { IssuesPanelShell } from './IssuesPanelShell'

export function IssuesPanelLead({ focusRequest }: { focusRequest: number }): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots(true)
  const lead =
    bots.find((bot) => bot.hostId === 'local' && isNamedLeadBot(bot)) ?? bots.find(isNamedLeadBot)
  const header = (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
      <h2 className="min-w-0 flex-1 truncate text-sm">
        <span className="font-semibold">{t('bots.issues.title', 'Goals')}</span>
        <span className="text-muted-foreground">
          {' · '}
          {t('bots.issues.coversEveryBot', 'every bot')}
        </span>
      </h2>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={t('bots.issues.close', 'Close goals')}
        onClick={closeIssuesPanel}
      >
        <X />
      </Button>
    </div>
  )
  return (
    <IssuesPanelShell
      focusRequest={focusRequest}
      className="flex min-h-0 flex-1 flex-col bg-sidebar text-foreground outline-none"
    >
      {lead ? (
        <LeadList key={botRefKey(lead)} bot={lead} header={header} />
      ) : (
        <>
          {header}
          <p className="px-3 py-3 text-xs text-muted-foreground">
            {t('bots.issues.noLead', 'There is no bot named Lead Bot.')}
          </p>
        </>
      )}
    </IssuesPanelShell>
  )
}

function LeadList({ bot, header }: { bot: Bot; header: React.ReactNode }): React.JSX.Element {
  const t = useTranslate()
  const members = useLeadBotMembers(bot)
  const bots = useBots(true)
  // Every bot of its computer until that names the Lead Bot's own set, which an older one cannot.
  const beside = useMemo(
    () => bots.filter((entry) => entry.hostId === bot.hostId),
    [bots, bot.hostId]
  )
  return (
    <AllBotItems
      bot={bot}
      members={members ?? beside}
      header={header}
      backLabel={t('bots.issues.tabList', 'Goals')}
      empty={
        <p className="text-xs text-muted-foreground">
          {t('bots.issues.empty.all', 'No goals here.')}
        </p>
      }
    />
  )
}

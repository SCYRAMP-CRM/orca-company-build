import { openQuick } from './quick-navigation'
import { Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'

export function BotQuickButton({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const selected = useAppStore(
    (s) =>
      s.activeView === 'quick' &&
      s.activeQuick?.instanceId === bot.id &&
      s.activeQuick.hostId === bot.hostId
  )
  return (
    <Button
      type="button"
      size="xs"
      variant={selected ? 'outline' : 'ghost-inset'}
      aria-current={selected ? 'page' : undefined}
      aria-label={t('agents.quick.for', 'Quick for {{name}}', { name: bot.name })}
      data-bot-quick={bot.id}
      className="w-full min-w-0 justify-start pointer-coarse:h-10"
      onClick={() => openQuick({ kind: 'quick', hostId: bot.hostId, instanceId: bot.id })}
    >
      <Zap aria-hidden className="size-3.5 text-muted-foreground" />
      {t('agents.quick.title', 'Quick')}
    </Button>
  )
}

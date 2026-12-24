// The row over an open item: Back, then whose item it is.
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Bot } from '../../../../../shared/bot-types'
import { BotAvatar } from '../BotAvatar'

export function BotItemBackRow({
  onBack,
  backLabel,
  owner,
  children
}: {
  onBack: () => void
  backLabel: string
  owner: Bot | null
  /** What the caller puts after the owner. */
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-1 px-3.5 pb-1 text-xs text-muted-foreground">
      <Button variant="ghost" size="xs" onClick={onBack}>
        <ArrowLeft />
        {backLabel}
      </Button>
      {owner ? (
        <span className="flex min-w-0 items-center gap-1.5 px-1 text-foreground">
          <BotAvatar bot={owner} className="size-4 shrink-0 rounded-full text-[9px]" />
          <span className="min-w-0 truncate">{owner.name}</span>
        </span>
      ) : null}
      {children}
    </div>
  )
}

import React, { useState } from 'react'
import {
  HeaderLayoutContext,
  HeaderToolsContext,
  SidebarHeaderMore,
  useHeaderOverflow
} from '@/components/sidebar/SidebarHeaderMore'
import { Button } from '@/components/ui/button'
import { Search } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { SIDEBAR_HEADER_REVEAL_ON_HOVER_CLASS } from '@/components/sidebar/sidebar-header-reveal'
import type { HostedEntry } from '../../../../shared/bots/bot-sidebar-host-filter'
import { BotSidebarOptionsMenu } from './BotSidebarOptionsMenu'
import { BotSidebarSearchButton } from './BotSidebarSearch'

/** The Bots header's options (shown on header hover, as in Projects) and search, which stays beside New. */
export function BotSidebarHeaderTools({
  entries,
  showSearch = true,
  searchOpen,
  searchButtonRef,
  onToggleSearch
}: {
  entries: readonly HostedEntry[]
  showSearch?: boolean
  searchOpen: boolean
  searchButtonRef: React.Ref<HTMLButtonElement>
  onToggleSearch: () => void
}): React.JSX.Element {
  const layout = React.useContext(HeaderLayoutContext)
  const overflow = useHeaderOverflow()
  const { preview } = React.useContext(HeaderToolsContext)
  const t = useTranslate()
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false)
  if (overflow || preview) {
    const direct = layout !== 'more'
    return (
      <>
        {direct ? (
          <BotSidebarSearchButton
            open={searchOpen}
            buttonRef={searchButtonRef}
            onToggle={onToggleSearch}
          />
        ) : null}
        <SidebarHeaderMore section="bots" buttonRef={direct ? undefined : searchButtonRef}>
          <BotSidebarOptionsMenu entries={entries} />
          {direct ? null : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              role="menuitem"
              aria-expanded={searchOpen}
              onClick={onToggleSearch}
            >
              <Search className="size-3.5" aria-hidden />
              {t('bots.search.open', 'Search bots')}
            </Button>
          )}
        </SidebarHeaderMore>
      </>
    )
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      <div
        className={cn(
          'flex shrink-0 items-center',
          SIDEBAR_HEADER_REVEAL_ON_HOVER_CLASS,
          optionsMenuOpen && 'can-hover:opacity-100'
        )}
      >
        <BotSidebarOptionsMenu entries={entries} onMenuOpenChange={setOptionsMenuOpen} />
      </div>
      {showSearch ? (
        <BotSidebarSearchButton
          open={searchOpen}
          buttonRef={searchButtonRef}
          onToggle={onToggleSearch}
        />
      ) : null}
    </div>
  )
}

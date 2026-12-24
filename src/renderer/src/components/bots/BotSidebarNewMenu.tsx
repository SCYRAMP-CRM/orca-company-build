import React, { useSyncExternalStore } from 'react'
import { Bot as BotIcon, Download, LayoutTemplate, Link2, Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { webRouteUrl } from '@/web/routes/web-route'
import { openBotShareLink } from './sharing/bot-share-receive-open'
import { openBotTemplates } from './templates/bot-templates-open'

// The + menu's rows only: 28px tall (a 20px line in the item's own 4px padding), roomier than other menus.
const BOT_MENU_ROW = 'flex min-h-5 items-center gap-2'

// A finger cannot hover and a narrow window has no room beside the menu, so the four ways to add an agent are
// listed in the menu itself there; a mouse on a wide window keeps the flyout.
const FLAT_MENU_MEDIA = '(pointer: coarse), (max-width: 700px)'

function subscribeFlatMenu(onChange: () => void): () => void {
  const query = window.matchMedia(FLAT_MENU_MEDIA)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function useFlatMenu(): boolean {
  return useSyncExternalStore(
    subscribeFlatMenu,
    () => window.matchMedia(FLAT_MENU_MEDIA).matches,
    () => false
  )
}

/** Opens the Agents page inside the running web app (no reload, so an unsent message survives); a modified click keeps the link's own behaviour. */
function openAgentsPage(event: React.MouseEvent<HTMLAnchorElement>): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return
  }
  event.preventDefault()
  window.history.pushState(null, '', webRouteUrl(window.location.pathname, 'agents'))
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function BotSidebarNewMenu({
  open,
  onOpenChange,
  canCreateGroup,
  onNewBot,
  onImport,
  onNewGroup
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canCreateGroup: boolean
  onNewBot: () => void
  onImport: () => void
  onNewGroup: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const newBotLabel = t('bots.section.newBot', 'New agent')
  const newLabel = t('bots.section.new', 'New agent or group')
  const flat = useFlatMenu()
  const addRows = (
    <>
      <DropdownMenuItem onSelect={onNewBot}>
        <span className={BOT_MENU_ROW}>
          <Plus className="size-3.5" />
          {t('bots.section.startFromScratch', 'Start from scratch')}
        </span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => openBotTemplates()}>
        <span className={BOT_MENU_ROW}>
          <LayoutTemplate className="size-3.5" />
          {t('bots.templates.browse', 'Browse Agent Templates')}
        </span>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => openBotShareLink(null)}>
        <span className={BOT_MENU_ROW}>
          <Link2 className="size-3.5" />
          {t('bots.share.receive.fromLinkMenu', 'From a link…')}
        </span>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onImport}>
        <span className={BOT_MENU_ROW}>
          <Download className="size-3.5" />
          {t('bots.import.menu', 'Import from another app…')}
        </span>
      </DropdownMenuItem>
    </>
  )
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0"
              aria-label={newLabel}
            >
              <Plus className="size-3" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {newLabel}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="bottom" align="start" sideOffset={6} collisionPadding={8}>
        {flat ? (
          <>
            <DropdownMenuLabel>{newBotLabel}</DropdownMenuLabel>
            {addRows}
            <DropdownMenuSeparator />
          </>
        ) : (
          /* New agent opens its dialog on click or Enter; hover or › shows the other ways to add one. */
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              onClick={(event) => {
                event.preventDefault()
                onNewBot()
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onNewBot()
                }
              }}
            >
              <span className={BOT_MENU_ROW}>
                <BotIcon className="size-3.5" />
                {newBotLabel}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent collisionPadding={8}>{addRows}</DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {/* A group needs two bots to talk to each other. */}
        <DropdownMenuItem disabled={!canCreateGroup} onSelect={onNewGroup}>
          <span className={BOT_MENU_ROW}>
            <Users className="size-3.5" />
            {t('bots.groups.newGroup', 'New group')}
          </span>
        </DropdownMenuItem>
        {/* The Agents page (Agent Templates, Agent Instances, Floors, issues) is a page of the web app: offered only
            there, on this same host, through the route the app already has. */}
        {isWebClientLocation() ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <a
                href={webRouteUrl(window.location.pathname, 'agents')}
                className={BOT_MENU_ROW}
                onClick={(event) => {
                  openAgentsPage(event)
                  // The in-page open cancels the click, which would also skip the menu's own close.
                  onOpenChange(false)
                }}
              >
                <BotIcon className="size-3.5" />
                {t('bots.section.manageAgents', 'Manage agents')}
              </a>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

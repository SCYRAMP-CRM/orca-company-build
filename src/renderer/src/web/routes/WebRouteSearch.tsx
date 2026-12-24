import { useEffect, useMemo, useRef, useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { androidBridge } from '@/lib/phone-layout/android-web-view'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { WebRouteSpotlight } from './WebRouteSpotlight'
import { webSearchChoices, type WebSearchChoice } from './web-route-search-model'
import type { WebRoute } from './web-route'

export function WebRouteSearch({
  route,
  onNavigate,
  onOpenNotes,
  agentsOnly = false
}: {
  route: WebRoute
  onNavigate: (route: WebRoute) => void
  onOpenNotes: () => void
  /** A device that may only use Agents is offered no other page. */
  agentsOnly?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const choices = useMemo(() => webSearchChoices(t, agentsOnly), [t, agentsOnly])

  useEffect(() => {
    const bridge = androidBridge()
    if (!open || !bridge) {
      return
    }
    const close = (): void => setOpen(false)
    window.addEventListener('orca-close-search', close)
    bridge.postMessage(JSON.stringify({ t: 'orca-search', open: true }))
    return () => {
      window.removeEventListener('orca-close-search', close)
      bridge.postMessage(JSON.stringify({ t: 'orca-search', open: false }))
    }
  }, [open])

  return (
    <>
      <Button
        ref={triggerRef}
        data-page-launch=""
        aria-label={t('web.routes.searchLabel', 'Search pages')}
        type="button"
        variant="web-nav"
        size="web-nav"
        className="mx-auto min-w-0 max-w-xl flex-1 justify-start"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SearchIcon aria-hidden className="size-5" />
        <span data-slot="page-launch-compact" className="truncate">
          {t('web.routes.search', 'Search')}
        </span>
        <span data-slot="page-launch-full" className="truncate">
          {t('web.routes.searchLabel', 'Search pages')}
        </span>
      </Button>
      <WebRouteSpotlight
        open={open}
        onOpenChange={setOpen}
        choices={choices}
        current={route}
        restoreFocusTo={triggerRef}
        onChoose={(choice: WebSearchChoice) => {
          setOpen(false)
          if (choice.action === 'notes') {
            onOpenNotes()
          } else if (choice.route) {
            onNavigate(choice.route)
          }
        }}
      />
    </>
  )
}

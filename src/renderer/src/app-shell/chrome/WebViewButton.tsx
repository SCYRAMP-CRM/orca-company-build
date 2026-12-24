import { useEffect, useRef, useState } from 'react'
import { MonitorSmartphoneIcon, ServerIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '../platform/web-client-location'

/** One device of the Orca ecosystem that has a web view. For now the only one is the Orca server on this PC. */
type WebViewDevice = { id: string; name: string; detail: string; url: string }

const ORCA_SERVER_URL = 'http://127.0.0.1:16787/'

const ECOSYSTEM_DEVICES: readonly WebViewDevice[] = [
  { id: 'orca-server', name: 'Orca server', detail: '127.0.0.1:16787', url: ORCA_SERVER_URL }
]

/**
 * Web View (desktop titlebar, beside the right sidebar toggle): a full-window view of the devices connected to the
 * Orca ecosystem, with the chosen device's web page in a frame. The Orca server is the only device so far.
 * Desktop app only: the web app embeds this shell too, and it is itself the web view, so it shows no button.
 */
export function WebViewButton(): React.JSX.Element | null {
  return isWebClientLocation() ? null : <DesktopWebViewButton />
}

function DesktopWebViewButton(): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [selectedId, setSelectedId] = useState(ECOSYSTEM_DEVICES[0].id)
  const dialog = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const label = t('webView.title', 'Web View')

  useEffect(() => {
    if (!open) {
      return
    }
    dialog.current?.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    const returnTo = trigger.current
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      returnTo?.focus()
    }
  }, [open])

  const selected =
    ECOSYSTEM_DEVICES.find((device) => device.id === selectedId) ?? ECOSYSTEM_DEVICES[0]

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={trigger}
            type="button"
            className="titlebar-icon-button mr-1"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
            data-web-view-button=""
          >
            <MonitorSmartphoneIcon size={14} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {label}
        </TooltipContent>
      </Tooltip>
      {open ? (
        <div
          ref={dialog}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          data-web-view=""
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className="fixed inset-0 z-[1000] flex flex-col bg-background outline-none"
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
            <h1 className="mr-2 text-base font-semibold">{label}</h1>
            <div
              role="tablist"
              aria-label={t('webView.devices', 'Devices')}
              className="flex min-w-0 flex-1 gap-2 overflow-x-auto"
            >
              {ECOSYSTEM_DEVICES.map((device) => (
                <Button
                  key={device.id}
                  type="button"
                  role="tab"
                  size="sm"
                  variant={device.id === selected.id ? 'secondary' : 'ghost'}
                  aria-selected={device.id === selected.id}
                  onClick={() => setSelectedId(device.id)}
                  className="shrink-0"
                >
                  <ServerIcon aria-hidden className="size-4" />
                  <span>{device.name}</span>
                  <span className="text-xs text-muted-foreground">{device.detail}</span>
                </Button>
              ))}
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t('webView.close', 'Close Web View')}
              onClick={() => setOpen(false)}
            >
              <XIcon aria-hidden className="size-5" />
            </Button>
          </header>
          <iframe
            key={selected.id}
            title={selected.name}
            src={selected.url}
            className="block min-h-0 w-full flex-1 border-0"
          />
        </div>
      ) : null}
    </>
  )
}

/** The right sidebar's own toggle, with Web View beside it while the sidebar is open (null stays null). */
export function withWebViewButton(toggle: React.ReactNode): React.ReactNode {
  return toggle ? (
    <>
      <WebViewButton />
      {toggle}
    </>
  ) : null
}

import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { samCrmInitialPath, samCrmPath, samCrmUrl } from './sam-crm-route'

const HELLO_TIMEOUT_MS = 10_000

/** SamCRM as this computer's server adds it. It is told nothing by Orca but the CRM page to open. */
export function SamCrmLocalFrame({
  origin,
  openNotes,
  onLost
}: {
  origin: string
  openNotes: () => void
  onLost: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const frame = useRef<HTMLIFrameElement>(null)
  const heard = useRef(false)
  const [src] = useState(() => {
    const path = samCrmInitialPath(window.location.search, window.location.hash)
    return `${origin}/orca-samcrm/frame?${new URLSearchParams({ path })}`
  })

  // A frame that never speaks was not served (the screen was switched off, or refused us): give Orca's page back.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!heard.current) {
        onLost()
      }
    }, HELLO_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [onLost])

  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      const child = frame.current?.contentWindow
      if (
        !child ||
        event.source !== child ||
        event.origin !== origin ||
        event.data?.source !== 'sam-crm-screen'
      ) {
        return
      }
      heard.current = true
      if (event.data.kind === 'tools') {
        openNotes()
      } else if (event.data.kind === 'route' && typeof event.data.path === 'string') {
        history.replaceState(
          history.state,
          '',
          samCrmUrl(window.location.pathname, samCrmPath(event.data.path))
        )
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin, openNotes])

  useEffect(() => {
    const previous = document.title
    document.title = 'CRM | Orca'
    return () => {
      document.title = previous
    }
  }, [])

  return (
    <iframe
      ref={frame}
      className="block h-full w-full border-0"
      title={t('web.routes.crm', 'CRM')}
      src={src}
      allow="clipboard-write; fullscreen"
      sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
    />
  )
}

import { useEffect, useEffectEvent, useState } from 'react'
import { Loader2, Server } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { connectDirectEntry } from './direct-entry-connect'

// Why bounded: a busy host is asked again on its own Retry-After a few times, then the normal card decides.
const MAX_BUSY_RETRIES = 3

type WebDirectEntryProps = {
  onConnected: () => void
  /** Anything that is not a connection (no endpoint, busy for good, bad answer): the existing pairing card. */
  onFallback: () => void
}

export function WebDirectEntry({
  onConnected,
  onFallback
}: WebDirectEntryProps): React.JSX.Element {
  const t = useTranslate()
  const [busySeconds, setBusySeconds] = useState<number | null>(null)
  const [retry, setRetry] = useState(0)

  const connected = useEffectEvent(onConnected)
  const fallBack = useEffectEvent(onFallback)

  useEffect(() => {
    let cancelled = false
    void connectDirectEntry(window.location).then((attempt) => {
      if (cancelled) {
        return
      }
      if (attempt.kind === 'connected') {
        connected()
      } else if (attempt.kind === 'busy' && retry < MAX_BUSY_RETRIES) {
        setBusySeconds(attempt.retryAfterSeconds)
      } else {
        fallBack()
      }
    })
    return () => {
      cancelled = true
    }
  }, [retry])

  useEffect(() => {
    if (busySeconds === null) {
      return
    }
    const timer = setTimeout(() => {
      if (busySeconds <= 1) {
        setBusySeconds(null)
        setRetry((count) => count + 1)
      } else {
        setBusySeconds(busySeconds - 1)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [busySeconds])

  return (
    <div className="flex min-h-full items-center justify-center bg-background px-4 py-6 text-foreground">
      <div className="flex w-full max-w-[520px] items-center gap-3 rounded-lg border border-border bg-card p-5 shadow-sm">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
          <Server size={18} aria-hidden />
        </div>
        <p className="min-w-0 flex-1 text-sm leading-5" role="status">
          {busySeconds === null
            ? t('web.directEntry.connecting', 'Connecting to this Orca server…')
            : t(
                'web.directEntry.busy',
                'This Orca server is busy. Trying again in {{seconds}} s…',
                { seconds: busySeconds }
              )}
        </p>
        <Loader2 size={16} className="shrink-0 animate-spin text-muted-foreground" aria-hidden />
      </div>
    </div>
  )
}

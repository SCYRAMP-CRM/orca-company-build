import { Loader2, Package, Rocket } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'

const releaseStatusSchema = z.object({
  source: z.string(),
  live: z.string().nullable(),
  released: z.string().nullable(),
  uncommitted: z.number(),
  phase: z.enum(['idle', 'compiling', 'checking', 'publishing', 'done', 'failed']),
  message: z.string().optional(),
  blocked: z.string().optional()
})
type ReleaseStatus = z.infer<typeof releaseStatusSchema>

async function requestRelease(action: 'status' | 'release', commit?: string): Promise<ReleaseStatus> {
  const query = new URLSearchParams({ action })
  if (commit) {
    query.set('commit', commit)
  }
  const response = await fetch(`/orca-release?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000)
  })
  if (!response.ok) {
    throw new Error('Release request failed')
  }
  return releaseStatusSchema.parse(await response.json())
}

/** Dev only: releases the committed Dev revision, and links to Build where Update installs it. */
export function ReleaseToProdButton({ buildHref }: { buildHref: string }): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<ReleaseStatus | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const busy =
    status?.phase === 'compiling' || status?.phase === 'checking' || status?.phase === 'publishing'

  const refresh = useCallback(async (action: 'status' | 'release' = 'status', commit?: string) => {
    try {
      setStatus(await requestRelease(action, commit))
      setUnavailable(false)
    } catch {
      setUnavailable(true)
    }
  }, [])

  useEffect(() => {
    if (!open) {
      return
    }
    setConfirming(false)
    void refresh()
    const timer = window.setInterval(() => void refresh(), 10_000)
    return () => window.clearInterval(timer)
  }, [open, refresh])

  const releasable =
    !unavailable && !busy && status && !status.blocked && status.source !== status.released

  function statusMessage(): string {
    if (unavailable) {
      return t('auto.releaseToProd.unavailable', 'Release to Prod is not available.')
    }
    if (!status) {
      return t('auto.releaseToProd.checking', 'Checking…')
    }
    if (status.phase === 'compiling') {
      return t('auto.releaseToProd.compiling', 'Compiling the release…')
    }
    if (status.phase === 'checking') {
      return t('auto.releaseToProd.scanning', 'Checking the release for private files…')
    }
    if (status.phase === 'publishing') {
      return t('auto.releaseToProd.publishing', 'Publishing…')
    }
    if (status.message) {
      return status.message
    }
    if (status.blocked) {
      return status.blocked
    }
    return status.source === status.released
      ? t('auto.releaseToProd.upToDate', 'Everything committed in Dev is released.')
      : t('auto.releaseToProd.ready', 'Dev revision {{revision}} is ready to release.', {
          revision: status.source.slice(0, 8)
        })
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="web-nav" size="web-nav">
          {busy ? (
            <Loader2 aria-hidden className="size-5 animate-spin" />
          ) : (
            <Package aria-hidden className="size-5" />
          )}
          {t('auto.buildUpdate.build', 'Build')}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" sideOffset={10} collisionPadding={12} className="w-72">
        <div className="space-y-3 p-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">
              {t('auto.releaseToProd.title', 'Release to Prod')}
            </p>
            <p className="text-xs text-muted-foreground" role="status">
              {statusMessage()}
            </p>
            {status && status.uncommitted > 0 ? (
              <p className="text-xs text-muted-foreground">
                {t(
                  'auto.releaseToProd.uncommitted',
                  '{{count}} uncommitted files in Dev are not included.',
                  { count: status.uncommitted }
                )}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {releasable ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (!confirming) {
                    setConfirming(true)
                    return
                  }
                  setConfirming(false)
                  void refresh('release', status.source)
                }}
              >
                <Rocket aria-hidden className="size-4" />
                {confirming
                  ? t('auto.releaseToProd.confirm', 'Confirm: publish {{revision}}', {
                      revision: status.source.slice(0, 8)
                    })
                  : t('auto.releaseToProd.title', 'Release to Prod')}
              </Button>
            ) : null}
            <Button asChild size="sm" variant="outline">
              <a href={buildHref} target="_blank" rel="noopener noreferrer">
                {t('auto.releaseToProd.openBuild', 'Open Build')}
              </a>
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

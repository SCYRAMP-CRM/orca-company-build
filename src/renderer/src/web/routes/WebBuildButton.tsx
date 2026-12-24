import { ArrowDownToLine, Loader2, Package } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { ReleaseToProdButton } from './ReleaseToProdButton'

const buildStatusSchema = z.object({
  current: z.string().nullable(),
  latest: z.string().nullable(),
  phase: z.enum(['idle', 'staging', 'restarting', 'failed']),
  message: z.string().optional(),
  source: z.literal('laptop').optional()
})
type BuildStatus = z.infer<typeof buildStatusSchema>

async function requestBuildStatus(
  action: 'status' | 'check' | 'apply',
  signal: AbortSignal,
  commit?: string
): Promise<BuildStatus> {
  const query = new URLSearchParams({ action })
  if (commit) {
    query.set('commit', commit)
  }
  const response = await fetch(`/orca-update?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
    throw new Error('Build update request failed')
  }
  return buildStatusSchema.parse(await response.json())
}

export function WebBuildButton(): React.JSX.Element {
  // The Dev connector serves the same navigation, but only Build hosts the updater.
  if (window.location.port === '16789' && window.location.hostname.endsWith('.ts.net')) {
    const build = new URL('/', window.location.origin)
    build.port = '16787'
    return <ReleaseToProdButton buildHref={build.href} />
  }
  return <BuildUpdateMenu />
}

function BuildUpdateMenu(): React.JSX.Element {
  const t = useTranslate()
  const [status, setStatus] = useState<BuildStatus | null>(null)
  const [working, setWorking] = useState(true)
  const [requestFailed, setRequestFailed] = useState(false)
  const request = useRef<AbortController | null>(null)
  const laptop = status?.source === 'laptop'
  const installing = status?.phase === 'staging' || status?.phase === 'restarting'
  const available =
    !requestFailed && status?.latest && status.latest !== status.current ? status.latest : null

  const run = useCallback(async (action: 'status' | 'check' | 'apply', commit?: string) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setWorking(true)
    setRequestFailed(false)
    const next = await requestBuildStatus(action, controller.signal, commit).catch(() => null)
    if (!controller.signal.aborted) {
      setRequestFailed(!next)
      if (next) {
        setStatus(next)
      }
      setWorking(false)
    }
  }, [])

  useEffect(() => {
    void run('status')
    return () => request.current?.abort()
  }, [run])

  useEffect(() => {
    if (!installing) {
      return
    }
    const controller = new AbortController()
    let delay = 1_000
    let timer: number
    const poll = async () => {
      const next = await requestBuildStatus('status', controller.signal).catch(() => null)
      if (controller.signal.aborted) {
        return
      }
      if (next?.phase === 'idle' && next.current && next.current === next.latest) {
        window.location.reload()
        return
      }
      setRequestFailed(!next)
      if (next) {
        setStatus(next)
      }
      delay = Math.min(delay * 2, 8_000)
      timer = window.setTimeout(() => void poll(), delay)
    }
    timer = window.setTimeout(() => void poll(), delay)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [installing])

  function statusMessage(): string | null {
    if (requestFailed) {
      return t('auto.buildUpdate.requestFailed', 'Could not reach the update service. Try again.')
    }
    if (working) {
      return t('auto.buildUpdate.checking', 'Checking for updates…')
    }
    if (status?.message) {
      return status.message
    }
    if (installing) {
      return t('auto.buildUpdate.installing', 'Updating Build…')
    }
    if (available) {
      return t('auto.buildUpdate.available', 'Update available')
    }
    return status?.current && status.current === status.latest
      ? t('auto.buildUpdate.upToDate', 'Build is up to date.')
      : null
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="web-nav" size="web-nav">
          {installing ? (
            <Loader2 aria-hidden className="size-5 animate-spin" />
          ) : available ? (
            <ArrowDownToLine aria-hidden className="size-5" />
          ) : (
            <Package aria-hidden className="size-5" />
          )}
          {laptop ? t('auto.buildUpdate.update', 'Update') : t('auto.buildUpdate.build', 'Build')}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" sideOffset={10} collisionPadding={12} className="w-72">
        <div className="space-y-3 p-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">{t('auto.buildUpdate.title', 'Orca Build')}</p>
            <p className="text-xs text-muted-foreground" role="status">
              {statusMessage()}
            </p>
            {status && (
              <p className="text-xs text-muted-foreground">
                {status.current
                  ? t('auto.buildUpdate.current', 'Installed revision {{revision}}', {
                      revision: status.current.slice(0, 8)
                    })
                  : t('auto.buildUpdate.legacy', 'Original Build installation')}
              </p>
            )}
            {available && !installing ? (
              <p className="text-xs text-muted-foreground">
                {laptop
                  ? t(
                      'auto.buildUpdate.localRestart',
                      'Updating restarts Orca on this computer and may interrupt active sessions.'
                    )
                  : t(
                      'auto.buildUpdate.restart',
                      'Installing restarts the shared Orca server and may interrupt active agent sessions.'
                    )}
              </p>
            ) : null}
          </div>
          {!installing ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={working}
                onClick={() => void run('check')}
              >
                {t('auto.buildUpdate.check', 'Check for updates')}
              </Button>
              {available ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={working}
                  onClick={() => void run('apply', available)}
                >
                  {laptop
                    ? t('auto.buildUpdate.update', 'Update')
                    : t('auto.buildUpdate.install', 'Install update')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}

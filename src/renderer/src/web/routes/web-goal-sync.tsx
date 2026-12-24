import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  GoalSyncPreview,
  GoalSyncStatus
} from '../../../../shared/goal-sync/goal-sync-contract'
import { hasRuntimeRpcErrorCode } from '../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeResult } from '../runtime/client/web-runtime-calls'

const REFRESH_MS = 10_000
const LONG_MS = 60_000

/** Item 118: the owner's switch for keeping this computer's bot issues as goals in the CRM. It shows
 *  how much would go and who could read it before anything is sent. */
export default function WebGoalSync(): React.JSX.Element | null {
  const t = useTranslate()
  const [status, setStatus] = useState<GoalSyncStatus | null>(null)
  const [preview, setPreview] = useState<GoalSyncPreview | null>(null)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [olderHost, setOlderHost] = useState(false)
  // A slow refresh must not overwrite the answer of a button pressed after it.
  const turn = useRef(0)

  const refresh = useCallback(async (): Promise<void> => {
    const mine = turn.current
    try {
      const next = await callRuntimeResult<GoalSyncStatus>('goalSync.status')
      if (mine === turn.current) {
        setStatus(next)
        setOlderHost(false)
      }
    } catch (error) {
      // Orca Dev runs on the Build server, which lacks the switch until a release: say so.
      if (mine === turn.current && hasRuntimeRpcErrorCode(error, 'method_not_found')) {
        setOlderHost(true)
      }
    }
  }, [])

  useEffect(
    () => installWindowVisibilityInterval({ run: () => void refresh(), intervalMs: REFRESH_MS }),
    [refresh]
  )

  const act = async (run: () => Promise<void>): Promise<void> => {
    turn.current += 1
    setBusy(true)
    setFailure('')
    try {
      await run()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
    setBusy(false)
  }
  const change = (method: string): Promise<void> =>
    act(async () => {
      setStatus(await callRuntimeResult<GoalSyncStatus>(method, undefined, LONG_MS))
      setPreview(null)
    })

  if (olderHost) {
    return (
      <p className="rounded-md border border-border p-3 text-sm text-muted-foreground">
        {t(
          'web.goalSync.afterRelease',
          'Copy to CRM Goals works after the next Orca release. Nothing is sent.'
        )}
      </p>
    )
  }
  if (!status?.connected) {
    return null
  }

  const problems = {
    offline: t(
      'web.goalSync.offline',
      'The CRM cannot be reached. Bot goals are saved here and sent when it can.'
    ),
    'not-set-up': t('web.goalSync.notSetUp', 'The CRM cannot take bot goals yet.'),
    disconnected: t(
      'web.goalSync.disconnected',
      'The CRM did not accept this computer’s code. Connect it again.'
    ),
    'other-computer': t('web.goalSync.otherComputer', 'This code belongs to another computer.'),
    refused: t('web.goalSync.refused', 'The CRM refused the bot goals from this computer.')
  }

  return (
    <section
      aria-labelledby="web-goal-sync-title"
      className="space-y-2 rounded-md border border-border p-3"
    >
      <h2 id="web-goal-sync-title" className="text-sm font-semibold">
        {t('web.goalSync.title', 'Copy to CRM Goals')}
      </h2>

      {status.enabled ? (
        <>
          <p className="text-sm">
            {t('web.goalSync.progress', '{{synced}} of {{total}} bot goals are in the CRM.', {
              synced: status.synced,
              total: status.total
            })}
            {status.waiting
              ? ` ${t('web.goalSync.waiting', '{{n}} waiting to be sent.', { n: status.waiting })}`
              : ''}
          </p>
          <p className="text-sm text-muted-foreground">
            {status.lastSyncedAt
              ? t('web.goalSync.lastSent', 'Last sent {{when}}.', {
                  when: new Date(status.lastSyncedAt).toLocaleString()
                })
              : t('web.goalSync.notSentYet', 'Nothing sent yet.')}
            {status.keptFromCrm
              ? ` ${t('web.goalSync.kept', '{{n}} keep a change made in the CRM.', { n: status.keptFromCrm })}`
              : ''}
            {status.removedInCrm
              ? ` ${t('web.goalSync.removed', '{{n}} were deleted in the CRM and stay deleted.', { n: status.removedInCrm })}`
              : ''}
            {status.refused
              ? ` ${t('web.goalSync.refusedCount', '{{n}} were refused.', { n: status.refused })}`
              : ''}
          </p>
          {status.problem ? (
            <p role="alert" className="text-sm text-destructive">
              {problems[status.problem]}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void change('goalSync.syncNow')}
            >
              {t('web.goalSync.syncNow', 'Sync now')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void change('goalSync.disable')}
            >
              {t('web.goalSync.turnOff', 'Stop sending')}
            </Button>
          </div>
        </>
      ) : preview ? (
        <>
          <p className="text-sm">
            {t(
              'web.goalSync.what',
              '{{issues}} bot goals from {{bots}} bots ({{open}} open, {{closed}} closed) with {{comments}} history entries will be copied to CRM Goals.',
              {
                issues: preview.issues,
                bots: preview.bots,
                open: preview.openIssues,
                closed: preview.closedIssues,
                comments: preview.comments
              }
            )}
          </p>
          <p className="text-sm font-semibold">
            {t(
              'web.goalSync.who',
              '{{readers}} people in {{organization}} can read them, members and advertisers. Only you and your agents can change them.',
              { readers: preview.readers, organization: preview.organization }
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {t(
              'web.goalSync.leftOut',
              'Attached files stay on this computer ({{files}}). Passages that look like passwords or keys, hidden before sending: {{secrets}}. This check cannot catch every one.',
              { files: preview.filesKeptHere, secrets: preview.hiddenSecrets }
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void change('goalSync.enable')}>
              {t('web.goalSync.turnOn', 'Send them and keep them in step')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPreview(null)}>
              {t('web.goalSync.cancel', 'Cancel')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t('web.goalSync.off', 'Off. Nothing new is sent to the CRM.')}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(async () =>
                setPreview(
                  await callRuntimeResult<GoalSyncPreview>('goalSync.preview', undefined, LONG_MS)
                )
              )
            }
          >
            {t('web.goalSync.review', 'See what would be sent')}
          </Button>
        </>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
    </section>
  )
}

import { useReducer, useState } from 'react'
import { History } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useBots } from '@/lib/bot-catalog'
import { readLiveBotHostIds } from '@/lib/bot-catalog-snapshot'
import { voiceChatRefFor } from '@/components/voice-mode/session/voice-chat-ref'
import { browserVoiceCallHistory } from '@/components/voice-mode/session/voice-call-history-store'
import {
  useVoiceModeSources,
  useVoiceSnapshot,
  isVoiceSessionLive
} from '@/components/voice-mode/ui/voice-mode-sources'
import { sameFleetBot } from '../../../../shared/bots/bot-fleet-routing'
import type { VoiceCallDestination } from '../../../../shared/bots/bot-voice-call-history'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

/** The sidebar's own line for past calls, at the right end. */
export function VoiceCallHistoryRow(): React.JSX.Element {
  return (
    <div className="mx-1 mb-1 flex shrink-0 justify-end">
      <VoiceCallHistoryButton />
    </div>
  )
}

export function VoiceCallHistoryButton(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const t = useTranslate()
  const locale = useIntlLocale()
  const historyLabel = t('bots.fleet.history.open', 'Voice call history')
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [, refresh] = useReducer((value: number) => value + 1, 0)
  const bots = useBots()
  const { controller } = useVoiceModeSources()
  const snapshot = useVoiceSnapshot()
  const liveHosts = readLiveBotHostIds()
  const canRead = (destination: VoiceCallDestination): boolean =>
    destination.bot
      ? bots.some(
          (bot) =>
            sameFleetBot(bot, destination.bot ?? null) &&
            !bot.paused &&
            liveHosts.includes(bot.hostId)
        )
      : voiceChatRefFor(destination)?.sessionId === destination.sessionId
  const records = open ? browserVoiceCallHistory().search(query, canRead) : []

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="muted-field-icon"
            size="icon-xs"
            aria-label={historyLabel}
            onClick={() => setOpen(true)}
          >
            <History className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {historyLabel}
        </TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent scrollable className="max-h-[85dvh] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t('bots.fleet.history.title', 'Voice calls')}</DialogTitle>
            <DialogDescription>
              {t(
                'bots.fleet.history.description',
                'Reopen a call with its last available bot. Your microphone starts only when you choose Resume.'
              )}
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label={t('bots.fleet.history.search', 'Search voice calls')}
            placeholder={t('bots.fleet.history.search', 'Search voice calls')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="scrollbar-sleek max-h-[50dvh] space-y-2 overflow-y-auto">
            {records.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t('bots.fleet.history.noMatches', 'No matching calls')}
              </p>
            ) : (
              records.map((record) => {
                const destination = record.destination
                const bot = destination.bot
                  ? bots.find((entry) => sameFleetBot(entry, destination.bot ?? null))
                  : null
                const name = bot?.name ?? t('bots.fleet.history.chat', 'Chat')
                return (
                  <section key={record.id} className="rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{name}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(record.startedAtMs).toLocaleString(locale)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isVoiceSessionLive(snapshot.phase)}
                          onClick={() => {
                            void controller.resumeCall(record.id).then((result) => {
                              if (result.ok) {
                                setOpen(false)
                              } else {
                                toast.error(
                                  t(
                                    'bots.fleet.history.reopenFailed',
                                    'This call cannot be reopened right now.'
                                  )
                                )
                              }
                            })
                          }}
                        >
                          {t('bots.fleet.history.resume', 'Resume')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleting(record.id)}
                        >
                          {t('bots.fleet.history.delete', 'Delete')}
                        </Button>
                      </div>
                    </div>
                    {deleting === record.id ? (
                      <div className="mt-2 flex items-center justify-end gap-2 text-xs">
                        <span className="mr-auto">
                          {t('bots.fleet.history.confirmDelete', 'Delete this call history?')}
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => setDeleting(null)}
                        >
                          {t('bots.fleet.history.cancel', 'Cancel')}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          onClick={() => {
                            browserVoiceCallHistory().remove(record.id)
                            setDeleting(null)
                            refresh()
                          }}
                        >
                          {t('bots.fleet.history.delete', 'Delete')}
                        </Button>
                      </div>
                    ) : null}
                    <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                      {record.events.slice(-8).map((event) => (
                        <p key={event.id} className="line-clamp-2">
                          {event.kind === 'transfer'
                            ? t('bots.fleet.history.switchedTo', 'Switched to {{name}}', {
                                name: event.name
                              })
                            : `${event.kind === 'user' ? t('bots.fleet.history.you', 'You') : t('bots.fleet.history.voice', 'Voice')}: ${event.text}`}
                        </p>
                      ))}
                    </div>
                  </section>
                )
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

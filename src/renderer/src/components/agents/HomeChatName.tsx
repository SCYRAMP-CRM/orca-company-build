import './home-prefix.css'
import { useAgents } from './AgentsContext'
import type { AgentChatInstance } from '../../../../shared/agents/agents-contract'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import {
  HOME_PREFIX_LIMIT,
  normalizeHomePrefix,
  homeDisplayName,
  homeNumber,
  type HomeDisplay
} from '../../../../shared/agents/home-prefix'

export function HomeChatName({ home, fallback }: { home?: HomeDisplay; fallback: string }) {
  if (!home?.prefix) {
    return <>{fallback}</>
  }
  return (
    <span
      className="flex min-w-0 max-w-full items-center @max-[7rem]/home-title:flex-col @max-[7rem]/home-title:items-start @max-[7rem]/home-title:text-2xs"
      title={homeDisplayName(home, fallback)}
    >
      <bdi className="min-w-0 max-w-full truncate">{home.prefix}</bdi>
      <span aria-hidden className="shrink-0 whitespace-pre @max-[7rem]/home-title:hidden">
        {' · '}
      </span>
      <span data-home-ordinal="" className="shrink-0 whitespace-nowrap">
        {homeNumber(home.ordinal)}
      </span>
    </span>
  )
}

export function RenameHomeDialog({
  home,
  onSave,
  onClose
}: {
  home: HomeDisplay
  onSave: (prefix: string) => Promise<void>
  onClose: () => void
}) {
  const t = useTranslate()
  const id = useId()
  const [draft, setText] = useState<string | null>(null)
  const text = draft ?? home.prefix
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const prefix = normalizeHomePrefix(text)
  async function save() {
    if (busy || prefix === null) {
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      await onSave(prefix)
      onClose()
    } catch {
      setBusy(false)
      setFailed(true)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent
        data-home-prefix-dialog=""
        showCloseButton={false}
        busy={busy}
        scrollable
        className="sm:max-w-sm"
      >
        <DialogHeader>
          <DialogTitle>{t('agents.homePrefix.rename', 'Rename Home Chat')}</DialogTitle>
          <DialogDescription>
            {t(
              'agents.homePrefix.hint',
              'Only you see this prefix. Leave it blank to restore the original name.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="flex min-w-0 flex-col gap-2">
            <label className="text-sm font-medium" htmlFor={id}>
              {t('agents.homePrefix.label', 'Prefix for Home {{number}}', { number: home.ordinal })}
            </label>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                id={id}
                dir="auto"
                className="min-w-0 flex-1 pointer-coarse:h-10"
                autoComplete="off"
                value={text}
                aria-invalid={prefix === null}
                disabled={busy}
                onChange={(event) => {
                  setText(event.target.value)
                  setFailed(false)
                }}
              />
              <span className="shrink-0 text-sm whitespace-nowrap">{`· ${homeNumber(home.ordinal)}`}</span>
            </div>
            {prefix === null || failed ? (
              <p role="alert" className="text-sm text-destructive">
                {prefix === null
                  ? t(
                      'agents.homePrefix.invalid',
                      'Use one line of visible text, up to {{limit}} characters.',
                      { limit: HOME_PREFIX_LIMIT }
                    )
                  : t(
                      'agents.homePrefix.failed',
                      'Could not save this prefix. Check your connection and access.'
                    )}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              {t('agents.homePrefix.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={busy || prefix === null}>
              {t('agents.homePrefix.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RenameAgentHome({ row, onClose }: { row: AgentChatInstance; onClose: () => void }) {
  const { host, changed } = useAgents()
  return (
    <RenameHomeDialog
      home={row.homeDisplay ?? { prefix: '', ordinal: row.ordinal }}
      onClose={onClose}
      onSave={async (prefix) => {
        await host.call('agents.chat.setHomePrefix', {
          instanceId: row.instanceId,
          chatId: row.chatId,
          prefix
        })
        changed()
      }}
    />
  )
}

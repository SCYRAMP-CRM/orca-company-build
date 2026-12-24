import { useState, useEffect, useRef } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useTranslate } from '@/i18n/use-translate'
import { refreshCrmBrowserProfile } from './crm-profile-store'

const endpoint = '/orca-auth/dev-shares'
const listing = z.object({
  chats: z.array(z.object({ id: z.string(), title: z.string().nullable() }))
})
const page = z.object({
  busy: z.boolean(),
  messages: z.array(
    z.object({ id: z.string(), role: z.enum(['user', 'assistant']), text: z.string() })
  )
})
type Share = { id: string; name: string; canSend: boolean }

async function request(input: unknown, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error'
  })
  if (!response.ok) {
    throw new Error('Dev chat unavailable')
  }
  return response.json()
}

export default function DevShareChats({ shares }: { shares: Share[] }): React.JSX.Element {
  const t = useTranslate()
  const [id, select] = useState(shares[0]?.id)
  const share = shares.find((row) => row.id === id)
  return (
    <section className="mx-auto flex h-full max-w-3xl flex-col gap-3 p-4">
      <h1 className="text-lg font-semibold">{t('web.devShare.title', 'Shared workspaces')}</h1>
      <div className="flex flex-wrap gap-2">
        {shares.map((entry) => (
          <Button
            key={entry.id}
            className="max-w-full"
            type="button"
            variant={id === entry.id ? 'default' : 'outline'}
            aria-pressed={id === entry.id}
            onClick={() => select(entry.id)}
          >
            <span className="truncate">{entry.name}</span>
          </Button>
        ))}
      </div>
      {share ? <Workspace key={share.id} share={share} /> : null}
    </section>
  )
}

function Workspace({ share }: { share: Share }): React.JSX.Element {
  const t = useTranslate()
  const [items, setItems] = useState<z.infer<typeof listing> | null>(null)
  const [selected, select] = useState('')
  const [error, fail] = useState(false)
  const [revision, refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void request({ kind: 'list', grantId: share.id }, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) {
          return
        }
        const parsed = listing.parse(value)
        setItems(parsed)
        select(parsed.chats[0]?.id ?? '')
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          fail(true)
          void refreshCrmBrowserProfile()
        }
      })
    return () => controller.abort()
  }, [share.id, revision])
  if (error) {
    return (
      <div role="alert">
        {t('web.devShare.unavailable', 'Workspace unavailable. Check your access and try again.')}
        <Button
          variant="outline"
          type="button"
          onClick={() => {
            fail(false)
            refresh((v) => v + 1)
          }}
        >
          {t('web.devShare.retry', 'Try again')}
        </Button>
      </div>
    )
  }
  if (!items) {
    return <p role="status">{t('web.devShare.loading', 'Opening workspace…')}</p>
  }
  if (!items.chats.length) {
    return <p>{t('web.devShare.empty', 'No chats are shared with this account.')}</p>
  }
  return (
    <>
      <select
        className="min-h-10 w-full shrink-0 rounded-md border border-input bg-background px-2 text-sm"
        aria-label={t('web.devShare.chats', 'Chats')}
        value={selected}
        onChange={(event) => select(event.target.value)}
      >
        {items.chats.map((chat) => (
          <option key={chat.id} value={chat.id}>
            {chat.title || t('web.devShare.untitled', 'Untitled chat')}
          </option>
        ))}
      </select>
      {selected ? <Chat key={selected} share={share} chatId={selected} /> : null}
    </>
  )
}

function watchChat(
  grantId: string,
  chatId: string,
  show: (value: z.infer<typeof page> | null) => void
): () => void {
  let active = true,
    retry: number | undefined
  let socket: WebSocket | undefined
  const connect = () => {
    if (!active) {
      return
    }
    const url = new URL(endpoint, window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    socket = new WebSocket(url)
    socket.onopen = () => socket?.send(JSON.stringify({ kind: 'open', grantId, chatId }))
    socket.onmessage = (event) => {
      if (!active) {
        return
      }
      try {
        show(page.parse(JSON.parse(event.data)))
      } catch {
        socket?.close()
      }
    }
    socket.onclose = () => {
      if (!active) {
        return
      }
      show(null)
      void refreshCrmBrowserProfile()
      retry = window.setTimeout(connect, 2500)
    }
  }
  connect()
  return () => {
    active = false
    window.clearTimeout(retry)
    socket?.close()
  }
}

function Chat({ share, chatId }: { share: Share; chatId: string }): React.JSX.Element {
  const t = useTranslate()
  const [snapshot, show] = useState<z.infer<typeof page> | null>(null)
  const [draft, edit] = useState('')
  const pending = useRef(false)
  const [sending, setSending] = useState(false)
  const [failed, fail] = useState(false)
  useEffect(() => watchChat(share.id, chatId, show), [share.id, chatId])
  async function send(): Promise<void> {
    if (!share.canSend || !draft.trim() || pending.current || !snapshot) {
      return
    }
    pending.current = true
    setSending(true)
    fail(false)
    const input = {
      kind: 'send',
      grantId: share.id,
      chatId,
      text: draft,
      messageId: createNonSecureContextUuid()
    }
    const ok = await request(input)
      .then((result) => z.object({ accepted: z.literal(true) }).safeParse(result).success)
      .catch(() => false)
    if (ok) {
      edit('')
    } else {
      fail(true)
      void refreshCrmBrowserProfile()
    }
    pending.current = false
    setSending(false)
  }
  return (
    <>
      <span className="text-xs text-muted-foreground" role="status">
        {!snapshot
          ? t('web.devShare.connecting', 'Connecting to chat…')
          : snapshot.busy
            ? t('web.devShare.replying', 'Replying…')
            : t('web.devShare.ready', 'Connected')}
      </span>
      <div
        role="log"
        aria-label={t('web.devShare.messages', 'Messages')}
        className="scrollbar-sleek min-h-24 flex-1 space-y-3 overflow-y-auto"
      >
        {snapshot?.messages.map((m) => (
          <div key={m.id} className="rounded-md border border-border p-3 text-sm">
            <p className="mb-1 font-medium">
              {m.role === 'user' ? t('web.devShare.you', 'You') : share.name}
            </p>
            <p className="whitespace-pre-wrap break-words">{m.text}</p>
          </div>
        ))}
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t('web.devShare.failed', 'Send was not confirmed. Check the chat before retrying.')}
        </p>
      ) : null}
      {share.canSend ? (
        <form
          className="flex shrink-0 items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <Textarea
            aria-label={t('web.devShare.message', 'Message')}
            value={draft}
            onChange={(event) => edit(event.target.value)}
            maxLength={4000}
            disabled={!snapshot || sending}
          />
          <Button type="submit" disabled={sending || !snapshot || !draft.trim()}>
            {t('web.devShare.send', 'Send')}
          </Button>
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">{t('web.devShare.readOnly', 'Read only')}</p>
      )}
    </>
  )
}

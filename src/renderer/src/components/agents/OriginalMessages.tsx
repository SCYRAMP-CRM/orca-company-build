import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SearchIcon,
  BookOpenIcon
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { OriginalQuery } from '../../../../shared/agents/agents-context-contract'
import type { AgentsCall } from './agents-api'
import { formatWhen } from './agents-model'
import { StateNotice, failureNoticeFor } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

type Props = { instanceId: string; chatId: string; call: AgentsCall }
type Source = Pick<OriginalQuery, 'sourceChatId' | 'anchor' | 'cursor'>

export function OriginalMessages({ instanceId, chatId, call }: Props): React.JSX.Element {
  const t = useTranslate()
  const [text, setText] = useState('')
  const [results, setResults] = useState<{ query: string; cursor?: string }>({ query: '' })
  const [source, setSource] = useState<Source | null>(null)
  const page = source ?? results
  const { state, reload } = useAgentsLoad(
    () => call('agents.context.originals', { instanceId, chatId, limit: 8, ...page }),
    [call, instanceId, chatId, page]
  )
  function move(cursor?: string) {
    if (source) {
      setSource({ sourceChatId: source.sourceChatId, cursor })
    } else {
      setResults({ query: results.query, cursor })
    }
  }
  const data = state.status === 'ready' ? state.data : null
  const focus = useRef<HTMLLIElement>(null)
  useLayoutEffect(() => {
    if (data && source?.anchor) {
      focus.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [data, source?.anchor])
  const label = t('agents.originals.search', 'Search messages')
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={label}>
      {source ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
          <Button size="sm" variant="ghost" onClick={() => setSource(null)}>
            <ArrowLeftIcon aria-hidden />
            {t('agents.originals.back', 'Back to results')}
          </Button>
          <span className="truncate text-xs text-muted-foreground">
            {t('agents.originals.readOnly', 'Original chat · Read only')}
          </span>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t(
              'agents.originals.info',
              'Search sent messages and completed replies. Reading a source won’t wake or interrupt the chat.'
            )}
          </p>
          <form
            className="flex min-w-0 gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setResults({ query: text.trim() })
            }}
          >
            <Input
              type="search"
              aria-label={label}
              className="min-w-0 flex-1"
              placeholder={t('agents.originals.placeholder', 'Words or #reference')}
              value={text}
              maxLength={280}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" size="sm">
              <SearchIcon aria-hidden />
              {t('agents.originals.find', 'Search')}
            </Button>
          </form>
        </>
      )}
      {state.status === 'loading' ? (
        <StateNotice kind="loading" />
      ) : state.status !== 'ready' ? (
        failureNoticeFor(
          state.failure,
          () => {
            move()
            reload()
          },
          t
        )
      ) : state.data.items.length === 0 ? (
        <StateNotice kind="empty" title={t('agents.originals.none', 'No matching messages')} />
      ) : (
        <ol
          key={JSON.stringify(page)}
          className="scrollbar-sleek max-h-[45dvh] min-w-0 divide-y divide-border overflow-y-auto rounded-md border border-border"
        >
          {state.data.items.map((row) => (
            <li
              key={row.anchor}
              ref={row.anchor === source?.anchor ? focus : undefined}
              aria-current={row.anchor === source?.anchor ? 'location' : undefined}
              className={`min-w-0 space-y-1 p-3 ${row.anchor === source?.anchor ? 'bg-accent' : ''}`}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">
                  {row.sourceName}
                </span>
                <span>
                  {row.role === 'user'
                    ? t('agents.originals.you', 'You')
                    : t('agents.originals.agent', 'Agent')}
                </span>
                <time dateTime={new Date(row.createdAt).toISOString()}>
                  {formatWhen(row.createdAt)}
                </time>
              </div>
              <p
                className={`whitespace-pre-wrap text-sm [overflow-wrap:anywhere] ${
                  source ? '' : 'line-clamp-4'
                }`}
              >
                {row.text}
              </p>
              {source && row.anchor === source.anchor ? (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    {t('agents.originals.reference', 'Message reference')}
                  </summary>
                  <code className="select-all break-all">#{row.anchor}</code>
                </details>
              ) : null}
              {!source ? (
                <Button
                  size="inline"
                  variant="link"
                  onClick={() => setSource({ sourceChatId: row.sourceChatId, anchor: row.anchor })}
                >
                  <BookOpenIcon aria-hidden />
                  {t('agents.originals.open', 'Read original')}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {data && (data.newer || data.older) ? (
        <div className="flex items-center justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!data.newer}
            onClick={() => move(data.newer)}
          >
            <ChevronLeftIcon aria-hidden />
            {t('agents.originals.newer', 'Newer')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!data.older}
            onClick={() => move(data.older)}
          >
            {t('agents.originals.older', 'Older')}
            <ChevronRightIcon aria-hidden />
          </Button>
        </div>
      ) : null}
    </section>
  )
}

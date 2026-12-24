import { useCallback, useRef, useState } from 'react'
import { Loader2Icon, LockIcon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { toAgentsFailure, type AgentsFailure } from './agents-api'
import { newRequestKey } from './agents-model'

/** Loading, error, denied and empty states, so no screen ever shows a blank or a fake result. */
export function StateNotice({
  kind,
  title,
  detail,
  onRetry
}: {
  kind: 'loading' | 'error' | 'denied' | 'empty'
  title?: string
  detail?: string
  onRetry?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const text = {
    loading: t('agents.state.loading', 'Loading…'),
    error: t('agents.state.error', 'Could not load this.'),
    denied: t('agents.state.denied', 'You do not have access to this.'),
    empty: t('agents.state.empty', 'Nothing here yet.')
  }[kind]
  return (
    <div
      role={kind === 'error' || kind === 'denied' ? 'alert' : 'status'}
      data-agents-state={kind}
      className="flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground"
    >
      {kind === 'loading' ? <Loader2Icon aria-hidden className="size-5 animate-spin" /> : null}
      {kind === 'error' ? (
        <TriangleAlertIcon aria-hidden className="size-5 text-destructive" />
      ) : null}
      {kind === 'denied' ? <LockIcon aria-hidden className="size-5" /> : null}
      <p className={cn(kind === 'error' && 'text-destructive')}>{title ?? text}</p>
      {detail ? <p className="max-w-md text-xs">{detail}</p> : null}
      {onRetry && (kind === 'error' || kind === 'denied') ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t('agents.state.retry', 'Try again')}
        </Button>
      ) : null}
    </div>
  )
}

export function failureNoticeFor(
  failure: AgentsFailure | null,
  onRetry: (() => void) | undefined,
  t: Translate
): React.JSX.Element {
  if (!failure) {
    return <StateNotice kind="error" onRetry={onRetry} />
  }
  if (isAccessRefusal(failure)) {
    return accessRefusalNotice(failure, onRetry, t)
  }
  return <StateNotice kind="error" detail={failure.message} onRetry={onRetry} />
}

export function isAccessRefusal(failure: AgentsFailure): boolean {
  return (
    failure.code === 'unauthenticated' || failure.code === 'revoked' || failure.code === 'forbidden'
  )
}

/**
 * The three refusals, each in its own words and never the server's raw text: removed by the owner (revoked), not set
 * up yet (unauthenticated; names this device so the owner can add it), and plain "no access" (forbidden).
 */
export function accessRefusalText(
  failure: AgentsFailure,
  t: Translate
): { title: string; kind: 'revoked' | 'unauthenticated' | 'forbidden' } {
  if (failure.code === 'revoked') {
    return {
      kind: 'revoked',
      title: t('agents.state.revoked', 'Your access to Agents was removed by the owner.')
    }
  }
  if (failure.code === 'unauthenticated') {
    return {
      kind: 'unauthenticated',
      title: failure.deviceId
        ? t(
            'agents.state.unboundDevice',
            'This device is not set up for Agents yet. Ask the owner to add you (device {{id}}).',
            { id: failure.deviceId }
          )
        : t(
            'agents.state.unbound',
            'This device is not set up for Agents yet. Ask the owner to add you.'
          )
    }
  }
  return { kind: 'forbidden', title: t('agents.state.denied', 'You do not have access to this.') }
}

export function accessRefusalNotice(
  failure: AgentsFailure,
  onRetry: (() => void) | undefined,
  t: Translate
): React.JSX.Element {
  const { title, kind } = accessRefusalText(failure, t)
  return (
    <div data-agents-refusal={kind}>
      <StateNotice
        kind="denied"
        title={title}
        onRetry={kind === 'forbidden' ? onRetry : undefined}
      />
    </div>
  )
}

export function Chip({
  children,
  tone = 'neutral',
  title
}: {
  children: React.ReactNode
  tone?: 'neutral' | 'engine' | 'floor' | 'crm' | 'warn' | 'good'
  title?: string
}): React.JSX.Element {
  const tones = {
    neutral: 'border-border text-muted-foreground',
    engine: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    floor: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    crm: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300',
    warn: 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    good: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  }
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-0.5 text-[11px] leading-4 font-medium',
        tones[tone]
      )}
    >
      {children}
    </span>
  )
}

/** The engine is the provider (Claude, Codex): it is shown as such and never called "agent". */
export function EngineChip({ engine }: { engine: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Chip tone="engine" title={t('agents.engine.title', 'Provider engine')}>
      {engine}
    </Chip>
  )
}

export function Field({
  label,
  hint,
  children,
  htmlFor
}: {
  label: string
  hint?: string
  children: React.ReactNode
  htmlFor?: string
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

export const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

export const textareaClass =
  'w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

/**
 * Runs one mutation at a time. The request key is made once per attempt and kept for a retry after a failure,
 * so a lost reply never repeats the action; it is replaced only after a success.
 */
export function useAgentsAction(): {
  run: <T>(task: (requestKey: string) => Promise<T>) => Promise<T | undefined>
  busy: boolean
  error: AgentsFailure | null
  clearError: () => void
} {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<AgentsFailure | null>(null)
  const key = useRef<string | null>(null)
  const running = useRef(false)
  const run = useCallback(async <T,>(task: (requestKey: string) => Promise<T>) => {
    if (running.current) {
      return undefined
    }
    running.current = true
    if (key.current === null) {
      key.current = newRequestKey()
    }
    setBusy(true)
    setError(null)
    let result: T | undefined
    try {
      result = await task(key.current)
      key.current = null
    } catch (caught) {
      setError(toAgentsFailure(caught))
    }
    running.current = false
    setBusy(false)
    return result
  }, [])
  return { run, busy, error, clearError: () => setError(null) }
}

export function ActionError({ error }: { error: AgentsFailure | null }): React.JSX.Element | null {
  const t = useTranslate()
  if (!error) {
    return null
  }
  const text =
    error.code === 'template_changed'
      ? t(
          'agents.error.templateChanged',
          'Someone saved a newer version first. Reload to see it, then apply your change again.'
        )
      : error.code === 'forbidden'
        ? t('agents.error.forbidden', 'You are not allowed to do that.')
        : error.message
  return (
    <p role="alert" data-agents-action-error="" className="text-sm text-destructive">
      {text}
    </p>
  )
}

export function LoadMore({
  hasMore,
  loading,
  onMore,
  shown,
  total
}: {
  hasMore: boolean
  loading: boolean
  onMore: () => void
  shown: number
  total: number
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-center justify-between gap-2 px-1 py-2 text-xs text-muted-foreground">
      <span data-agents-count="">
        {t('agents.list.showing', 'Showing {{shown}} of {{total}}', { shown, total })}
      </span>
      {hasMore ? (
        <Button size="sm" variant="outline" disabled={loading} onClick={onMore}>
          {loading ? t('agents.state.loading', 'Loading…') : t('agents.list.more', 'Show more')}
        </Button>
      ) : null}
    </div>
  )
}

/** A row of tabs that scrolls sideways on a narrow screen and moves with the arrow keys. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label
}: {
  tabs: { id: T; label: React.ReactNode }[]
  value: T
  onChange: (id: T) => void
  label: string
}): React.JSX.Element {
  const refs = useRef(new Map<string, HTMLButtonElement>())
  function onKeyDown(event: React.KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const target = tabs[event.key === 'Home' ? 0 : tabs.length - 1]
      onChange(target.id)
      refs.current.get(target.id)?.focus()
      return
    }
    if (step === 0) {
      return
    }
    event.preventDefault()
    const target = tabs[(index + step + tabs.length) % tabs.length]
    onChange(target.id)
    refs.current.get(target.id)?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      className="scrollbar-sleek -mx-1 flex gap-1 overflow-x-auto border-b border-border px-1"
    >
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(node) => {
            if (node) {
              refs.current.set(tab.id, node)
            }
          }}
          type="button"
          role="tab"
          id={`agents-tab-${tab.id}`}
          aria-selected={value === tab.id}
          tabIndex={value === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => onKeyDown(event, index)}
          className={cn(
            'shrink-0 border-b-2 px-3 py-2 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring',
            value === tab.id
              ? 'border-foreground font-medium text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function floorCountLabel(t: Translate, count: number): string {
  return count === 1
    ? t('agents.instance.floorOne', '1 Floor')
    : t('agents.instance.floorCount', '{{count}} Floors', { count })
}

import { useId, useMemo } from 'react'
import { SearchIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentInstanceSummary } from '../../../../shared/agents/agents-contract'
import type { FloorOption } from './agents-api'
import { useAgents, useSearchBox } from './AgentsContext'
import { EngineChip, StateNotice } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

const SHOWN = 30

/**
 * Searches the Floors this computer knows. With 1,000 of them only the first matches are drawn; the rest
 * need a longer search, never a long scroll.
 */
export function FloorPicker({
  value,
  onChange,
  exclude,
  allowNone,
  noneLabel,
  label
}: {
  value: string | null
  onChange: (floor: FloorOption | null) => void
  exclude?: ReadonlySet<string>
  allowNone?: boolean
  noneLabel?: string
  label?: string
}): React.JSX.Element {
  const t = useTranslate()
  const { floors, floorsReady } = useAgents()
  const { text, setText } = useSearchBox()
  const id = useId()
  const query = text.trim().toLowerCase()
  const matches = useMemo(
    () =>
      floors.filter(
        (f) =>
          !exclude?.has(f.id) &&
          (!query || f.name.toLowerCase().includes(query) || f.id.toLowerCase().includes(query))
      ),
    [floors, exclude, query]
  )
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-agents-floor-picker="">
      <div className="relative">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={label ?? t('agents.floors.searchPicker', 'Search Floors')}
          placeholder={t('agents.floors.searchPicker', 'Search Floors')}
          inset="leadingIcon"
        />
      </div>
      <ul
        role="listbox"
        aria-label={label ?? t('agents.floors.pickerList', 'Floors')}
        id={id}
        className="scrollbar-sleek max-h-48 overflow-y-auto rounded-md border border-border"
      >
        {allowNone ? (
          <li>
            <PickRow
              selected={value === null}
              onClick={() => onChange(null)}
              primary={noneLabel ?? t('agents.issue.standalone', 'Standalone (no Floor)')}
            />
          </li>
        ) : null}
        {!floorsReady ? (
          <li>
            <StateNotice kind="loading" />
          </li>
        ) : matches.length === 0 ? (
          <li className="px-3 py-3 text-sm text-muted-foreground">
            {t('agents.floors.noMatch', 'No Floor matches.')}
          </li>
        ) : (
          matches.slice(0, SHOWN).map((floor) => (
            <li key={floor.id}>
              <PickRow
                selected={value === floor.id}
                onClick={() => onChange(floor)}
                primary={floor.name}
                secondary={floor.id}
              />
            </li>
          ))
        )}
        {matches.length > SHOWN ? (
          <li className="px-3 py-2 text-xs text-muted-foreground">
            {t('agents.floors.keepTyping', '{{count}} more. Type to narrow the list.', {
              count: matches.length - SHOWN
            })}
          </li>
        ) : null}
      </ul>
    </div>
  )
}

function PickRow({
  selected,
  onClick,
  primary,
  secondary
}: {
  selected: boolean
  onClick: () => void
  primary: string
  secondary?: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className={cn(
        'flex w-full min-w-0 items-baseline justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none',
        selected && 'bg-accent font-medium'
      )}
    >
      <span className="truncate">{primary}</span>
      {secondary ? (
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{secondary}</span>
      ) : null}
    </button>
  )
}

/** Picks one Agent Instance the caller may see, by searching the server (never a client-side guess). */
export function InstancePicker({
  value,
  onChange,
  templateId,
  mine,
  allowNone,
  noneLabel,
  label
}: {
  value: string
  onChange: (instance: AgentInstanceSummary | null) => void
  templateId?: string
  mine?: boolean
  allowNone?: boolean
  noneLabel?: string
  label: string
}): React.JSX.Element {
  const t = useTranslate()
  const { host, version } = useAgents()
  const { text, setText, query } = useSearchBox()
  const { state } = useAgentsLoad(
    () => host.call('agents.instances.list', { query, templateId, mine, limit: 30 }),
    [host, query, templateId, mine, version]
  )
  const items = state.data?.items ?? []
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Input
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={`${label}: ${t('agents.instances.search', 'Search instances')}`}
        placeholder={t('agents.instances.search', 'Search instances')}
      />
      <ul
        role="listbox"
        aria-label={label}
        className="scrollbar-sleek max-h-40 overflow-y-auto rounded-md border border-border"
      >
        {allowNone ? (
          <li>
            <PickRow
              selected={value === ''}
              onClick={() => onChange(null)}
              primary={noneLabel ?? t('agents.filter.any', 'Any')}
            />
          </li>
        ) : null}
        {state.status === 'loading' && items.length === 0 ? (
          <li>
            <StateNotice kind="loading" />
          </li>
        ) : state.status === 'error' || state.status === 'denied' ? (
          <li className="px-3 py-3 text-sm text-destructive">
            {'failure' in state ? state.failure.message : ''}
          </li>
        ) : items.length === 0 ? (
          <li className="px-3 py-3 text-sm text-muted-foreground">
            {t('agents.instances.noMatch', 'No instance matches.')}
          </li>
        ) : (
          items.map((instance) => (
            <li key={instance.id}>
              <button
                type="button"
                role="option"
                aria-selected={value === instance.id}
                onClick={() => onChange(instance)}
                className={cn(
                  'flex w-full min-w-0 flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none',
                  value === instance.id && 'bg-accent font-medium'
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{instance.name}</span>
                  <EngineChip engine={instance.engine} />
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {t('agents.owner', 'Owner {{name}}', { name: instance.ownerName })}
                  {instance.templateName ? ` · ${instance.templateName}` : ''}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  )
}

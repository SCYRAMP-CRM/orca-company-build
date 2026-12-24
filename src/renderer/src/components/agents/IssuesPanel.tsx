import { useMemo, useState } from 'react'
import { FilterIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import {
  activeFilterCount,
  buildIssueFilter,
  EMPTY_ISSUE_FILTERS,
  type IssueFilterFields
} from './agents-model'
import { useAgents } from './AgentsContext'
import { Chip, failureNoticeFor, LoadMore, StateNotice } from './AgentsUi'
import { useAgentsPaged, useDebounced } from './use-agents-data'
import { IssueFilters } from './IssueFilters'
import { IssueRow } from './IssueRow'
import { NewIssueForm } from './NewIssueForm'

const PAGE = 50

export type IssueScope = {
  templateId?: string
  instanceId?: string
  floorId?: string
}

/**
 * Issues the caller may see, newest first, a page at a time. `scope` pins a template, instance or Floor; the
 * filters narrow the rest. Everything is filtered on the server, so the list never claims more than it was told.
 */
export function IssuesPanel({
  scope,
  allowCreate,
  createDefaults,
  hiddenFilters
}: {
  scope?: IssueScope
  allowCreate?: boolean
  createDefaults?: { floorId?: string; originChatId?: string; originInstanceId?: string }
  hiddenFilters?: readonly ('template' | 'instance')[]
}): React.JSX.Element {
  const t = useTranslate()
  const { host, version, changed } = useAgents()
  const [fields, setFields] = useState<IssueFilterFields>(EMPTY_ISSUE_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [creating, setCreating] = useState(Boolean(createDefaults))
  const [openId, setOpenId] = useState<string | null>(null)
  const query = useDebounced(fields.query)
  const { templateId, instanceId, floorId } = scope ?? {}
  const filter = useMemo(
    () => ({
      ...buildIssueFilter({ ...fields, query }),
      ...(templateId ? { templateId } : {}),
      ...(instanceId ? { instanceId } : {}),
      ...(floorId ? { floorId } : {})
    }),
    [fields, query, templateId, instanceId, floorId]
  )
  const paged = useAgentsPaged(
    (cursor) => host.call('agents.issues.list', { filter, limit: PAGE, cursor }),
    (issue) => issue.id,
    [host, JSON.stringify(filter), version]
  )
  const creators = useMemo(() => {
    const seen = new Map<string, string>()
    for (const issue of paged.items) {
      seen.set(issue.creatorUserId, issue.creatorName)
    }
    return [...seen]
  }, [paged.items])
  const filterCount = activeFilterCount(fields)
  const patch = (next: Partial<IssueFilterFields>): void => setFields((f) => ({ ...f, ...next }))

  return (
    <div className="flex flex-col gap-3" data-agents-tab="issues">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-48">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={fields.query}
            onChange={(event) => patch({ query: event.target.value })}
            aria-label={t('agents.issues.search', 'Search goals')}
            placeholder={t('agents.issues.search', 'Search goals')}
            inset="leadingIcon"
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <FilterIcon aria-hidden className="size-4" />
          {t('agents.filtersTitle', 'Filters')}
          {filterCount > 0 ? <Chip tone="warn">{filterCount}</Chip> : null}
        </Button>
        {allowCreate ? (
          <Button size="sm" onClick={() => setCreating((open) => !open)} aria-expanded={creating}>
            <PlusIcon aria-hidden className="size-4" />
            {t('agents.issue.new', 'New goal')}
          </Button>
        ) : null}
      </div>

      {filtersOpen ? (
        <IssueFilters
          fields={fields}
          patch={patch}
          creators={creators}
          hidden={hiddenFilters ?? []}
          onClear={() => setFields({ ...EMPTY_ISSUE_FILTERS, query: fields.query })}
        />
      ) : null}

      {creating ? (
        <NewIssueForm
          defaults={createDefaults}
          scopeInstanceId={scope?.instanceId}
          onDone={() => {
            setCreating(false)
            changed()
          }}
          onCancel={() => setCreating(false)}
        />
      ) : null}

      {paged.status === 'loading' && paged.items.length === 0 ? (
        <StateNotice kind="loading" />
      ) : paged.status === 'error' || paged.status === 'denied' ? (
        failureNoticeFor(paged.failure, paged.reload, t)
      ) : paged.items.length === 0 ? (
        <StateNotice
          kind="empty"
          title={
            filterCount > 0 || query
              ? t('agents.issues.noMatch', 'No goal matches these filters.')
              : t('agents.issues.none', 'No goals yet.')
          }
        />
      ) : (
        <>
          <ul
            className="flex flex-col divide-y divide-border rounded-lg border border-border"
            data-agents-issue-list=""
          >
            {paged.items.map((issue) => (
              <IssueRow
                key={issue.id}
                issue={issue}
                open={openId === issue.id}
                onToggle={() => setOpenId((id) => (id === issue.id ? null : issue.id))}
              />
            ))}
          </ul>
          <LoadMore
            hasMore={paged.hasMore}
            loading={paged.loadingMore}
            onMore={paged.loadMore}
            shown={paged.items.length}
            total={paged.total}
          />
        </>
      )}
    </div>
  )
}

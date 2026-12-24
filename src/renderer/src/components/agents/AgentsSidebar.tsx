import { BotIcon, HomeIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { uiCollator } from '@/i18n/ui-intl-formatters'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentsSelection } from './agents-model'
import { useAgents, useSearchBox } from './AgentsContext'
import { failureNoticeFor, LoadMore, StateNotice } from './AgentsUi'
import { useAgentsPaged } from './use-agents-data'

export function AgentsSidebar({
  selection,
  parentId
}: {
  selection: AgentsSelection
  parentId: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const { host, version, select } = useAgents()
  const { text, setText, query } = useSearchBox()
  const templates = useAgentsPaged(
    (cursor) =>
      host.call('agents.templates.list', {
        readOnly: true,
        query: query || undefined,
        limit: 50,
        cursor
      }),
    (row) => row.id,
    [host, version, query]
  )
  // Until an agent is linked to a template it has no Instance tab to appear in, so it keeps its own
  // row. These rows disappear by themselves as agents are linked.
  const unlinked = useAgentsPaged(
    async (cursor) => {
      const page = await host.call('agents.instances.list', {
        readOnly: true,
        withoutVisibleTemplate: true,
        query: query || undefined,
        limit: 50,
        cursor
      })
      return {
        ...page,
        items: [
          ...page.items
            .filter((item) => !item.templateId)
            .map((item) => ({
              kind: 'instance' as const,
              id: item.id,
              name: item.name,
              owner: item.ownerName
            })),
          ...(page.pendingBots ?? []).map((item) => ({
            kind: 'pending' as const,
            id: item.id,
            name: item.name,
            owner: ''
          }))
        ]
      }
    },
    (row) => row.id,
    [host, version, query]
  )
  const sources = [templates, unlinked]
  const failed = sources.find((page) => page.status === 'error' || page.status === 'denied')
  const loading = sources.some((page) => page.status === 'loading')
  const selected = selection.kind === 'template' ? selection.id : parentId
  // A catalog template is listed once someone the viewer can see has an instance of it.
  const shownTemplates = templates.items.filter(
    (row) => row.origin !== 'builtin' || row.instanceCount > 0
  )
  const omitted = templates.items.length - shownTemplates.length
  const rows = [
    ...shownTemplates.map((item) => ({
      kind: 'template' as const,
      id: item.id,
      name: item.name,
      owner: item.ownerName
    })),
    ...unlinked.items
  ]
  const collator = uiCollator({ numeric: true })
  rows.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id))
  const nameCounts = new Map<string, number>()
  for (const { name } of rows) {
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  }
  const hasMore = sources.some((page) => page.hasMore)
  const search = t('agents.directory.search', 'Search templates')
  return (
    <nav
      aria-label={t('agents.sidebar.label', 'Agents')}
      data-agents-sidebar=""
      className="flex h-full min-h-0 min-w-0 flex-col gap-3 bg-sidebar p-3 text-sidebar-foreground"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
          {t('agents.page.title', 'Agents')}
        </h2>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('agents.home.title', 'Home')}
          title={t('agents.home.title', 'Home')}
          aria-current={selection.kind === 'home' ? 'page' : undefined}
          onClick={() => select({ kind: 'home' })}
          className="pointer-coarse:size-11"
        >
          <HomeIcon aria-hidden className="size-4" />
        </Button>
        <Button
          size="sm"
          onClick={() => select({ kind: 'new-template' })}
          className="pointer-coarse:h-11"
        >
          <PlusIcon aria-hidden className="size-4" />
          {t('agents.sidebar.newTemplate', 'New')}
        </Button>
      </div>
      <div className="relative min-w-0">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          type="search"
          maxLength={200}
          aria-label={search}
          placeholder={search}
          inset="leadingIcon"
        />
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto border-t border-border pt-2">
        {failed ? (
          failureNoticeFor(failed.failure, failed.reload, t)
        ) : loading ? (
          <StateNotice kind="loading" />
        ) : (
          <>
            {!rows.length && !hasMore && (
              <StateNotice
                kind="empty"
                title={
                  query
                    ? t('agents.directory.noResults', 'No matching templates.')
                    : t('agents.directory.none', 'No templates yet. Choose New to create one.')
                }
              />
            )}
            <ul data-agents-rows="" className="flex flex-col gap-1">
              {rows.map((row) => {
                const active =
                  row.kind === 'template'
                    ? row.id === selected
                    : selection.kind === row.kind && row.id === selection.id
                const duplicate = (nameCounts.get(row.name) ?? 0) > 1
                return (
                  <li key={`${row.kind}:${row.id}`}>
                    <button
                      type="button"
                      data-agent-id={row.id}
                      data-agent-kind={row.kind}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => select({ kind: row.kind, id: row.id })}
                      className={cn(
                        'flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                        active && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                      )}
                    >
                      <BotIcon aria-hidden className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate" title={row.name}>
                          {row.name}
                        </span>
                        {row.kind === 'pending' && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {t('agents.directory.registration', 'Registration pending')}
                          </span>
                        )}
                        {duplicate && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {row.owner} · {row.id.slice(-6)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            {hasMore && (
              <LoadMore
                hasMore
                loading={sources.some((page) => page.loadingMore)}
                onMore={() => {
                  for (const page of sources) {
                    if (page.hasMore) {
                      page.loadMore()
                    }
                  }
                }}
                shown={rows.filter((row) => row.kind !== 'pending').length}
                total={templates.total - omitted + unlinked.total}
              />
            )}
          </>
        )}
      </div>
    </nav>
  )
}

import { useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { rankSettingsSearchItems } from '@/components/settings/search/settings-search'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isExecuted, useFeatureInventory, type FeatureEnvironment } from './feature-log'
import { FeatureLogEntry } from './FeatureLogEntry'
import { useFeatureSearch } from './feature-search'
import { FEATURE_GROUPS } from './web-feature-definition'
import type { WebRoute } from './web-route'

type Filter = 'all' | 'executed' | 'todo'

export default function WebFeatures({
  environment,
  navigate
}: {
  environment: FeatureEnvironment
  navigate: (route: WebRoute) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { dates, groups, labels, statuses, searchEntries } = useFeatureSearch()
  const { catalog } = useFeatureInventory(environment)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [filter, setFilter] = useState<Filter>('all')
  const title = t('web.routes.features', 'Features')
  const executed = catalog.filter(isExecuted).length
  const counts = { all: catalog.length, executed, todo: catalog.length - executed }
  const categories = FEATURE_GROUPS.filter((id) => catalog.some((entry) => entry.group === id))
  // Keep namespace searches literal instead of matching words scattered across the history.
  const id = query.trim().toLowerCase()
  const byId = /^[\w-]+:[\w.-]*$/.test(id)
  const candidates = catalog.filter(
    (entry) =>
      (!byId || entry.id.toLowerCase().startsWith(id)) &&
      (group === 'all' || entry.group === group) &&
      (filter === 'all' || (filter === 'executed') === isExecuted(entry))
  )
  const results = rankSettingsSearchItems(query, candidates, searchEntries)
  const clear = (): void => {
    setQuery('')
    setGroup('all')
    setFilter('all')
  }
  const filtered = query !== '' || group !== 'all' || filter !== 'all'

  return (
    <section
      aria-labelledby="web-features-title"
      className="scrollbar-sleek h-full overflow-y-auto bg-background text-foreground"
      tabIndex={0}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-4 pb-12 sm:gap-5 sm:px-6 sm:pt-7">
        <header className="space-y-1">
          <h1 id="web-features-title" className="text-2xl font-semibold">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {environment === 'company'
              ? t(
                  'web.features.companyLogIntro',
                  'Company has its own feature log. The Company Dev and Build releases and their connection are planned.'
                )
              : t(
                  'web.features.logIntro',
                  'Search your requests, updates, source files and commits alongside the Orca catalog.'
                )}
          </p>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
            <Progress
              className="h-1.5 min-w-0 flex-1"
              value={catalog.length ? (executed * 100) / catalog.length : 0}
              aria-label={t('web.features.progressLabel', 'Features executed')}
            />
            <span className="text-sm tabular-nums">
              {t('web.features.executedCount', '{{executed}} of {{total}} executed', {
                executed,
                total: catalog.length
              })}
            </span>
          </div>
          <div
            role="group"
            aria-label={t('web.features.executionStatus', 'Execution status')}
            className="flex max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-1"
          >
            {(['all', 'executed', 'todo'] as const).map((value) => (
              <Button
                key={value}
                variant={filter === value ? 'outline' : 'ghost'}
                size="sm"
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {labels[value]}
                <span aria-hidden className="hidden text-muted-foreground tabular-nums sm:inline">
                  {counts[value]}
                </span>
              </Button>
            ))}
          </div>
        </div>

        <div
          className={cn(
            'grid gap-2',
            categories.length > 1 && 'sm:grid-cols-[minmax(0,1fr)_12rem]'
          )}
        >
          <div className="relative">
            <SearchIcon
              aria-hidden
              className="pointer-events-none absolute top-3 left-2.5 size-4 text-muted-foreground"
            />
            <Input
              type="search"
              inset="leadingIcon"
              className="h-10"
              aria-label={t('web.features.searchLabel', 'Search features')}
              placeholder={t('web.features.searchPlaceholder', 'Search features…')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {categories.length > 1 && (
            <Select value={group} onValueChange={setGroup}>
              <SelectTrigger
                className="h-10! w-full min-w-0"
                aria-label={t('web.features.groupLabel', 'Category')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('web.features.allGroups', 'All categories')}</SelectItem>
                {categories.map((id) => (
                  <SelectItem key={id} value={id}>
                    {groups[id]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {filtered && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground tabular-nums">
              {t('web.features.resultCount', '{{shown}} of {{total}} features', {
                shown: results.length,
                total: catalog.length
              })}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={clear}>
              {t('web.features.clearFilters', 'Clear filters')}
            </Button>
          </div>
        )}

        {results.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm">
            {t('web.features.noResults', 'No features match your search and filters.')}
          </p>
        ) : (
          <ol aria-label={title} className="space-y-3">
            {results.map(({ item }) => (
              <FeatureLogEntry
                key={item.id}
                entry={item}
                category={groups[item.group]}
                availability={statuses[item.status]}
                executionLabel={isExecuted(item) ? labels.executed : labels.todo}
                dates={dates}
                navigate={navigate}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

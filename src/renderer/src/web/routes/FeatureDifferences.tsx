import { useState } from 'react'
import { CheckCircle2Icon, CircleDashedIcon, SearchIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useFeatureSearch } from './feature-search'
import {
  isExecuted,
  useFeatureInventory,
  statusNames,
  type EnvironmentFeature
} from './feature-log'

function FeatureCell({
  entry,
  excluded,
  name
}: {
  entry?: EnvironmentFeature
  excluded: boolean
  name: string
}): React.JSX.Element {
  const t = useTranslate()
  if (!entry) {
    return (
      <span className="text-muted-foreground">
        {excluded
          ? t('web.features.excluded', 'Excluded')
          : t('web.features.undecided', 'Undecided')}
      </span>
    )
  }
  const executed = isExecuted(entry)
  return (
    <>
      <div className="flex items-start gap-1.5 font-medium">
        {executed ? (
          <CheckCircle2Icon aria-hidden className="mt-0.5 hidden size-4 shrink-0 sm:block" />
        ) : (
          <CircleDashedIcon
            aria-hidden
            className="mt-0.5 hidden size-4 shrink-0 text-muted-foreground sm:block"
          />
        )}
        {executed
          ? t('web.features.executed', 'Executed')
          : t('web.features.toBeExecuted', 'To be executed')}
      </div>
      {entry.title !== name && <p className="mt-1 text-xs text-muted-foreground">{entry.title}</p>}
      {(entry.status === 'setup' || entry.status === 'preview') && (
        <p className="mt-1 text-xs text-muted-foreground">{statusNames(t)[entry.status]}</p>
      )}
    </>
  )
}

export function FeatureDifferences(): React.JSX.Element {
  const t = useTranslate()
  const personal = useFeatureInventory('personal')
  const company = useFeatureInventory('company')
  const { searchEntries } = useFeatureSearch()
  const [query, setQuery] = useState('')
  const [decidedOnly, setDecidedOnly] = useState(false)
  const ids = new Set([...personal.entries.keys(), ...company.entries.keys()])
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = [...ids].flatMap((id) => {
    const left = personal.entries.get(id)
    const right = company.entries.get(id)
    if (decidedOnly && !right && !company.excluded.has(id)) {
      return []
    }
    if (terms.length) {
      const text = [left, right]
        .flatMap((entry) => (entry ? searchEntries(entry) : []))
        .flatMap((field) => [field.title, field.description, ...(field.keywords ?? [])])
        .join(' ')
        .toLowerCase()
      if (!terms.every((term) => text.includes(term))) {
        return []
      }
    }
    return [{ id, left, right, name: left?.title ?? right?.title ?? id }]
  })
  return (
    <section
      aria-labelledby="feature-comparison"
      className="h-full overflow-y-auto scrollbar-sleek"
    >
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 sm:space-y-5 sm:px-8 sm:py-7">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold" id="feature-comparison">
            {t('web.features.comparePersonal', 'Personal vs Company')}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t(
              'web.features.comparePersonalHint',
              'Undecided means the feature has no Company decision yet.'
            )}
          </p>
        </header>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-56">
            <SearchIcon
              aria-hidden
              className="pointer-events-none absolute top-3 left-2.5 size-4 text-muted-foreground"
            />
            <Input
              type="search"
              inset="leadingIcon"
              className="h-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('web.features.searchLabel', 'Search features')}
              placeholder={t('web.features.searchPlaceholder', 'Search features…')}
            />
          </div>
          <Button
            variant={decidedOnly ? 'secondary' : 'outline'}
            aria-pressed={decidedOnly}
            onClick={() => setDecidedOnly(!decidedOnly)}
          >
            {t('web.features.hideUndecided', 'Hide undecided')}
          </Button>
        </div>
        <p role="status" className="text-sm text-muted-foreground tabular-nums">
          {t('web.features.resultCount', '{{shown}} of {{total}} features', {
            shown: rows.length,
            total: ids.size
          })}
        </p>
        <div className="rounded-xl border border-border bg-card">
          <table
            aria-labelledby="feature-comparison"
            className="w-full table-fixed text-left text-xs leading-snug wrap-anywhere sm:text-sm"
          >
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                <th scope="col" className="w-[38%] rounded-tl-xl p-2 font-semibold sm:px-4 sm:py-3">
                  {t('web.features.feature', 'Feature')}
                </th>
                <th scope="col" className="p-2 font-semibold sm:px-4 sm:py-3">
                  {t('web.features.personal', 'Personal')}
                </th>
                <th scope="col" className="rounded-tr-xl p-2 font-semibold sm:px-4 sm:py-3">
                  {t('web.features.company', 'Company')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ name, id, left, right }) => (
                <tr key={id} data-comparison-id={id} className="align-top">
                  <th scope="row" className="p-2 font-medium sm:px-4 sm:py-3">
                    {name}
                  </th>
                  <td className="p-2 sm:px-4 sm:py-3">
                    <FeatureCell entry={left} excluded={personal.excluded.has(id)} name={name} />
                  </td>
                  <td className="p-2 sm:px-4 sm:py-3">
                    <FeatureCell entry={right} excluded={company.excluded.has(id)} name={name} />
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={3} className="p-5 text-center text-muted-foreground">
                    {t('web.features.noResults', 'No features match your search and filters.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

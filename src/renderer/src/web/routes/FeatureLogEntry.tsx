import { useId, type MouseEvent } from 'react'
import { ArrowUpRightIcon, CheckIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isExecuted, type EnvironmentFeature } from './feature-log'
import { FeatureHistory } from './FeatureHistory'
import { samCrmUrl } from './sam-crm-route'
import type { FeatureDestination } from './web-feature-catalog'
import { webDevDestinationUrl, webRouteUrl, type WebRoute } from './web-route'

function FeatureLink({
  destination,
  title,
  navigate
}: {
  destination: FeatureDestination
  title: string
  navigate: (route: WebRoute) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { pathname } = window.location
  const href =
    'route' in destination
      ? destination.samCrm
        ? samCrmUrl(pathname, destination.samCrm)
        : webRouteUrl(pathname, destination.route)
      : webDevDestinationUrl(pathname, destination.devPage)
  const follow = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (
      'route' in destination &&
      !destination.samCrm &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      event.button === 0
    ) {
      event.preventDefault()
      navigate(destination.route)
    }
  }
  return (
    <Button variant="ghost-inset" size="sm" asChild>
      <a
        href={href}
        onClick={follow}
        aria-label={t('web.features.openFeature', 'Open {{feature}}', { feature: title })}
      >
        {t('web.features.open', 'Open')}
        <ArrowUpRightIcon aria-hidden className="size-4" />
      </a>
    </Button>
  )
}

type FeatureLogEntryProps = {
  entry: EnvironmentFeature
  category: string
  executionLabel: string
  availability: string
  dates: Intl.DateTimeFormat
  navigate: (route: WebRoute) => void
}

export function FeatureLogEntry({
  entry,
  category,
  executionLabel,
  availability,
  dates,
  navigate
}: FeatureLogEntryProps): React.JSX.Element {
  const t = useTranslate()
  const headingId = useId()
  const executed = isExecuted(entry)
  const setupNote = entry.status === 'setup' || entry.status === 'preview' ? availability : null
  const details = [category, setupNote, entry.location].filter(Boolean).join(' · ')

  return (
    <li
      data-feature-id={entry.id}
      data-feature-source={entry.source}
      data-feature-status={entry.status}
      data-execution={executed ? 'executed' : 'todo'}
    >
      <Card size="sm">
        <article
          aria-labelledby={headingId}
          className="flex items-start gap-2 px-3 py-1 sm:gap-3 sm:px-4"
        >
          <span
            aria-hidden
            className={cn(
              'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border',
              executed
                ? 'border-status-success bg-status-success text-background'
                : 'border-muted-foreground/50'
            )}
          >
            {executed && <CheckIcon className="size-3.5" strokeWidth={3} />}
          </span>
          <div className="min-w-0 flex-1 space-y-3 wrap-anywhere">
            <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
              <h2 className="min-w-0 text-sm font-semibold sm:text-base" id={headingId}>
                <span className="mr-1 font-mono text-xs font-normal text-muted-foreground">
                  {entry.id}
                </span>{' '}
                {entry.title}
              </h2>
              <Badge variant={executed ? 'success' : 'outline'}>{executionLabel}</Badge>
            </div>
            {entry.description && <p className="text-sm leading-relaxed">{entry.description}</p>}
            {entry.history && <FeatureHistory history={entry.history} dates={dates} />}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-xs text-muted-foreground">{details}</p>
              {entry.id === 'storage:google-drive' && (
                <Button size="sm" variant="outline" asChild>
                  <a href="?page=features&tab=moving-parts&step=storage">
                    {t('web.storage.view', 'View Google Drive storage')}
                  </a>
                </Button>
              )}
              {entry.id === 'web:moving-parts' && (
                <Button size="sm" variant="outline" asChild>
                  <a href="?page=features&tab=moving-parts">
                    {t('web.routes.movingParts', 'Moving Parts')}
                  </a>
                </Button>
              )}
              {entry.destination && (
                <FeatureLink
                  destination={entry.destination}
                  title={entry.title}
                  navigate={navigate}
                />
              )}
            </div>
          </div>
        </article>
      </Card>
    </li>
  )
}

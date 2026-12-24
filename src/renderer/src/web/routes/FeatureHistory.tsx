import { Fragment } from 'react'
import { ExternalLinkIcon } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { commitLabel, historyLabels, type LogInfo } from './feature-log'

function Commits({ commits }: { commits: LogInfo['commits'] }): React.JSX.Element {
  const t = useTranslate()
  return (
    <ul className="space-y-1.5">
      {commits.map((commit) => (
        <li key={commit.sha} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {commit.href ? (
            <a
              className="inline-flex items-center gap-1 text-xs underline underline-offset-2"
              href={commit.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              <code>{commit.sha.slice(0, 8)}</code>
              {commitLabel(t, commit)}
              <ExternalLinkIcon aria-hidden className="size-3" />
            </a>
          ) : (
            <span className="text-xs text-muted-foreground">
              <code>{commit.sha.length === 40 ? commit.sha.slice(0, 8) : commit.sha}</code> ·{' '}
              {commitLabel(t, commit)}
            </span>
          )}
          <span>{commit.summary}</span>
        </li>
      ))}
    </ul>
  )
}

export function FeatureHistory({
  history,
  dates
}: {
  history: LogInfo
  dates: Intl.DateTimeFormat
}): React.JSX.Element {
  const t = useTranslate()
  const {
    request,
    updates,
    added,
    done,
    implementation,
    files,
    verification,
    release,
    limits,
    commits
  } = history
  const labels = historyLabels(t, dates, history)
  const details = [
    { label: labels.implementation, value: implementation },
    {
      label: labels.files,
      value: files.length > 0 && (
        <ul className="space-y-1 font-mono text-xs">
          {files.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      )
    },
    { label: labels.verification, value: verification },
    { label: labels.release, value: release },
    { label: labels.limits, value: limits },
    {
      label: labels.commits,
      value: commits.length > 0 && <Commits commits={commits} />
    }
  ].filter((detail) => detail.value)

  return (
    <>
      {request && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{labels.request}</p>
          <blockquote className="border-l-2 border-border pl-3 text-sm leading-relaxed whitespace-pre-wrap">
            {request}
          </blockquote>
        </div>
      )}
      {updates.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{labels.updates}</p>
          <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed marker:text-muted-foreground">
            {updates.map(({ date, note }) => (
              <li key={date + note}>
                <time className="mr-2 text-xs text-muted-foreground tabular-nums" dateTime={date}>
                  {dates.format(new Date(date))}
                </time>
                {note}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(added || done) && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {added && <time dateTime={added}>{labels.asked}</time>}
          {added && done && ' · '}
          {done && <time dateTime={done}>{labels.built}</time>}
        </p>
      )}
      {details.length > 0 && (
        <dl className="grid gap-x-3 gap-y-1 border-t border-border pt-3 text-sm leading-relaxed sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-2">
          {details.map(({ label, value }) => (
            <Fragment key={label}>
              <dt className="mt-1 text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="min-w-0">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
    </>
  )
}

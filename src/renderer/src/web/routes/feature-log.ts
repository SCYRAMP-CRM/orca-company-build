import { useMemo } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { crmBrowserGateEnabled } from './crm-profile-store'
import { samCrmEnabled } from './sam-crm-route'
import { buildWebFeatureCatalog, type CatalogFeature } from './web-feature-catalog'
import { FEATURE_GROUPS, FEATURE_STATUSES, type FeatureStatus } from './web-feature-definition'
import companyLog from './company-features.html?raw'
import personalLog from './personal-features.html?raw'

export type FeatureEnvironment = 'personal' | 'company'
export type LogInfo = {
  request: string
  added?: string
  done?: string
  updates: { date: string; note: string }[]
  implementation: string
  files: string[]
  verification: string
  release: string
  limits: string
  commits: { sha: string; summary: string; href?: string; unconfirmed: boolean }[]
}
export type EnvironmentFeature = CatalogFeature & { history?: LogInfo }

export function commitLabel(t: Translate, commit: LogInfo['commits'][number]): string {
  if (commit.unconfirmed) {
    return t('web.features.unconfirmedCommit', 'Unconfirmed private commit')
  }
  return commit.href
    ? t('web.features.githubCommit', 'GitHub')
    : t('web.features.localCommit', 'Local commit')
}

export function historyLabels(t: Translate, dates: Intl.DateTimeFormat, history: LogInfo) {
  const { added, done } = history
  return {
    asked:
      added && t('web.features.askedOn', 'Asked {{date}}', { date: dates.format(new Date(added)) }),
    built:
      done && t('web.features.builtOn', 'Built {{date}}', { date: dates.format(new Date(done)) }),
    request: history.request && t('web.features.youSaid', 'You said'),
    updates: history.updates.length ? t('web.features.addedLater', 'Added later') : '',
    implementation: history.implementation && t('web.features.implementation', 'Implementation'),
    files: history.files.length ? t('web.features.sourceFiles', 'Source files') : '',
    verification: history.verification && t('web.features.verification', 'Verification'),
    release: history.release && t('web.features.release', 'Release'),
    limits: history.limits && t('web.features.limits', 'Limits'),
    commits: history.commits.length ? t('web.features.commits', 'Commits') : ''
  }
}

export function isExecuted(entry: EnvironmentFeature): boolean {
  return entry.status === 'available' || Boolean(entry.history?.done)
}

export function statusNames(t: Translate): Record<FeatureStatus, string> {
  return {
    available: t('web.features.statuses.available', 'Available'),
    setup: t('web.features.statuses.setup', 'Setup required'),
    preview: t('web.features.statuses.preview', 'Preview'),
    planned: t('web.features.statuses.planned', 'Planned')
  }
}

function logDate(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid feature date ${value}`)
  }
  return value
}

function content(element: Element | null): string {
  return element?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

function readHistory(article: HTMLElement): LogInfo {
  const { added, done } = article.dataset
  return {
    request: content(article.querySelector('blockquote')),
    added: added && logDate(added),
    done: done && logDate(done),
    updates: Array.from(article.querySelectorAll('[data-update]'), (element) => ({
      date: logDate(element.getAttribute('data-update') ?? ''),
      note: content(element)
    })),
    implementation: content(article.querySelector('[data-implementation]')),
    files: Array.from(article.querySelectorAll('[data-file]'), content),
    verification: content(article.querySelector('[data-verification]')),
    release: content(article.querySelector('[data-release]')),
    limits: content(article.querySelector('[data-limits]')),
    commits: Array.from(article.querySelectorAll<HTMLElement>('[data-commit]'), (element) => {
      const { commit: sha = '' } = element.dataset
      if (!/^[0-9a-f]{7,40}$/.test(sha)) {
        throw new Error(`Invalid feature commit ${sha}`)
      }
      // Only mark an exact SHA confirmed after checking it in this repository.
      const unconfirmed = element.hasAttribute('data-unconfirmed')
      const href = undefined
      return { sha, summary: content(element), href, unconfirmed }
    })
  }
}

function readLog(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const excluded = new Set<string>()
  const entries = new Map<string, EnvironmentFeature>()
  const catalogHistory = new Map<string, LogInfo>()
  for (const article of doc.querySelectorAll<HTMLElement>('article[data-id]')) {
    const { id, status, group = 'pages' } = article.dataset
    if (!id || entries.has(id) || excluded.has(id) || catalogHistory.has(id)) {
      throw new Error('Missing or duplicate feature log ID')
    }
    if (status === 'excluded') {
      excluded.add(id)
      continue
    }
    // A gated module gets history only when its owning catalog exposes it.
    if (status === 'catalog') {
      catalogHistory.set(id, readHistory(article))
      continue
    }
    const state = FEATURE_STATUSES.find((value) => value === status)
    const category = FEATURE_GROUPS.find((value) => value === group)
    const title = content(article.querySelector('h2'))
    if (!state || !title || !category) {
      throw new Error(`Invalid feature log entry ${id}`)
    }
    entries.set(id, {
      id,
      title,
      description: content(article.querySelector('p')),
      source: 'declared',
      status: state,
      group: category,
      history: readHistory(article)
    })
  }
  return { entries, excluded, catalogHistory }
}

const logs = { personal: readLog(personalLog), company: readLog(companyLog) }

export function useFeatureInventory(environment: FeatureEnvironment) {
  const t = useTranslate()
  const crmEnabled = crmBrowserGateEnabled()
  const samCrm = samCrmEnabled()
  return useMemo(() => {
    const log = logs[environment]
    const entries = new Map(log.entries)
    if (environment === 'personal') {
      for (const item of buildWebFeatureCatalog(t, crmEnabled, samCrm)) {
        if (log.excluded.has(item.id)) {
          continue
        }
        const recorded = entries.get(item.id)
        entries.set(item.id, {
          ...item,
          history: recorded?.history ?? log.catalogHistory.get(item.id),
          keywords: recorded ? [...(item.keywords ?? []), item.description] : item.keywords,
          description: recorded?.description ?? item.description
        })
      }
    }
    return { entries, catalog: Array.from(entries.values()), excluded: log.excluded }
  }, [environment, t, crmEnabled, samCrm])
}

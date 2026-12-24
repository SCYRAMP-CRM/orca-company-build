import type { SettingsSearchEntry } from '@/components/settings/search/settings-search'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  commitLabel,
  historyLabels,
  isExecuted,
  statusNames,
  type EnvironmentFeature
} from './feature-log'
import type { FeatureGroup } from './web-feature-definition'

export function useFeatureSearch() {
  const t = useTranslate()
  const dates = new Intl.DateTimeFormat(useIntlLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })
  const groups: Record<FeatureGroup, string> = {
    pages: t('web.features.groups.pages', 'Pages'),
    workspaces: t('web.features.groups.workspaces', 'Floors & workspaces'),
    workbench: t('web.features.groups.workbench', 'Workbench'),
    chat: t('web.features.groups.chat', 'Agent chat'),
    voice: t('web.features.groups.voice', 'Voice'),
    bots: t('web.features.groups.bots', 'Bots & items'),
    automations: t('web.features.groups.automations', 'Automations'),
    integrations: t('web.features.groups.integrations', 'Integrations'),
    crm: t('web.features.groups.crm', 'CRM & Drive'),
    commands: t('web.features.groups.commands', 'Commands'),
    settings: t('web.features.groups.settings', 'Settings')
  }

  const statuses = statusNames(t)
  const labels = {
    all: t('web.features.all', 'All'),
    executed: t('web.features.executed', 'Executed'),
    todo: t('web.features.toBeExecuted', 'To be executed')
  }

  function searchEntries(entry: EnvironmentFeature): SettingsSearchEntry[] {
    const { history, destination } = entry
    const keywords = [
      entry.id,
      entry.source,
      entry.location ?? '',
      groups[entry.group],
      statuses[entry.status],
      isExecuted(entry) ? labels.executed : labels.todo,
      ...(entry.keywords ?? [])
    ]
    if (destination) {
      keywords.push(
        'route' in destination ? (destination.samCrm ?? destination.route) : destination.devPage
      )
    }
    if (history) {
      keywords.push(
        ...Object.values(historyLabels(t, dates, history)).filter(
          (label): label is string => !!label
        ),
        history.request,
        history.implementation,
        history.verification,
        history.release,
        history.limits,
        ...history.files,
        ...history.updates.map((update) => update.note)
      )
      for (const date of [
        history.added,
        history.done,
        ...history.updates.map((update) => update.date)
      ]) {
        if (date) {
          keywords.push(date, dates.format(new Date(date)))
        }
      }
      for (const commit of history.commits) {
        keywords.push(commit.sha, commit.summary, commitLabel(t, commit), commit.href ?? '')
      }
    }
    return [
      { title: entry.title, description: entry.description, keywords },
      ...(entry.searchEntries ?? [])
    ]
  }

  return { dates, groups, labels, statuses, searchEntries }
}

import type { Translate } from '@/i18n/use-translate'
import type { FeatureDefinition } from '@/web/routes/web-feature-definition'

export default function features(t: Translate): readonly FeatureDefinition[] {
  return [
    {
      id: 'automation-schedule',
      title: t('web.features.entries.automation-schedule.title', 'Scheduled automations'),
      description: t(
        'web.features.entries.automation-schedule.description',
        'Run supported agent jobs on a schedule and inspect the results of past runs.'
      ),
      group: 'automations',
      status: 'setup',
      location: t('web.features.entries.automation-schedule.location', 'Orca · Automations'),
      keywords: [
        t('web.features.entries.automation-schedule.keyword1', 'recurring'),
        t('web.features.entries.automation-schedule.keyword2', 'cron'),
        t('web.features.entries.automation-schedule.keyword3', 'run history')
      ]
    },
    {
      id: 'automation-webhook',
      title: t('web.features.entries.automation-webhook.title', 'Webhook triggers'),
      description: t(
        'web.features.entries.automation-webhook.description',
        'Configure a bot webhook to wake a run from a supported external event.'
      ),
      group: 'automations',
      status: 'setup',
      location: t('web.features.entries.automation-webhook.location', 'Bot Home · Webhooks'),
      keywords: [
        t('web.features.entries.automation-webhook.keyword1', 'event trigger'),
        t('web.features.entries.automation-webhook.keyword2', 'HTTP')
      ]
    },
    {
      id: 'orchestration-runs',
      title: t('web.features.entries.orchestration-runs.title', 'Multi-agent runs'),
      description: t(
        'web.features.entries.orchestration-runs.description',
        'Dispatch and follow workers, record task progress, and collect results in one orchestration run.'
      ),
      group: 'automations',
      status: 'setup',
      location: t('web.features.entries.orchestration-runs.location', 'Orca · Agent orchestration'),
      keywords: [
        t('web.features.entries.orchestration-runs.keyword1', 'coordination'),
        t('web.features.entries.orchestration-runs.keyword2', 'worker'),
        t('web.features.entries.orchestration-runs.keyword3', 'dispatch')
      ]
    },
    {
      id: 'crm-access',
      title: t('web.features.entries.crm-access.title', 'CRM browser access'),
      description: t(
        'web.features.entries.crm-access.description',
        'Sign in through CRM and open the workspace or bot chats allowed by the Orca Dev access policy.'
      ),
      group: 'crm',
      status: 'setup',
      location: t('web.features.entries.crm-access.location', 'Orca Dev · CRM'),
      keywords: [
        t('web.features.entries.crm-access.keyword1', 'session'),
        t('web.features.entries.crm-access.keyword2', 'direct entry'),
        t('web.features.entries.crm-access.keyword3', 'sign in')
      ]
    }
  ]
}

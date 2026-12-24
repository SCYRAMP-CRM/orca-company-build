import type { Translate } from '@/i18n/use-translate'
import type { FeatureDefinition } from '@/web/routes/web-feature-definition'

export default function features(t: Translate): readonly FeatureDefinition[] {
  return [
    {
      id: 'bot-home',
      title: t('web.features.entries.bot-home.title', 'Bot Home and fleet'),
      description: t(
        'web.features.entries.bot-home.description',
        'Create and manage bots, organize the fleet, and open a bot’s chat, work, and settings.'
      ),
      group: 'bots',
      status: 'available',
      location: t('web.features.entries.bot-home.location', 'Orca · Bots')
    },
    {
      id: 'bot-items',
      title: t('web.features.entries.bot-items.title', 'Bot Items'),
      description: t(
        'web.features.entries.bot-items.description',
        'Open the work items a bot is tracking, review their status, and continue a conversation on an item.'
      ),
      group: 'bots',
      status: 'available',
      location: t('web.features.entries.bot-items.location', 'Bot Home · Items'),
      keywords: [
        t('web.features.entries.bot-items.keyword1', 'tasks'),
        t('web.features.entries.bot-items.keyword2', 'triage'),
        t('web.features.entries.bot-items.keyword3', 'queue'),
        t('web.features.entries.bot-items.keyword4', 'work items')
      ]
    },
    {
      id: 'bot-memory',
      title: t('web.features.entries.bot-memory.title', 'Bot memory and skills'),
      description: t(
        'web.features.entries.bot-memory.description',
        'Give a bot reusable instructions and skills. Review the memory it carries between runs.'
      ),
      group: 'bots',
      status: 'available',
      location: t('web.features.entries.bot-memory.location', 'Bot Home · Settings')
    },
    {
      id: 'bot-workspace',
      title: t('web.features.entries.bot-workspace.title', 'Bot workspaces'),
      description: t(
        'web.features.entries.bot-workspace.description',
        'Attach work to a bot, open its workspaces, and remove a workspace from the bot when no longer needed.'
      ),
      group: 'bots',
      status: 'available',
      location: t('web.features.entries.bot-workspace.location', 'Bot Home · Workspaces'),
      keywords: [
        t('web.features.entries.bot-workspace.keyword1', 'hand to bot'),
        t('web.features.entries.bot-workspace.keyword2', 'remove from bot')
      ]
    },
    {
      id: 'bot-control',
      title: t('web.features.entries.bot-control.title', 'Bot runs and collaboration'),
      description: t(
        'web.features.entries.bot-control.description',
        'Hand work to bots and follow their updates. Hosts and integrations determine which tools each bot can use.'
      ),
      group: 'bots',
      status: 'setup',
      location: t('web.features.entries.bot-control.location', 'Bot Home')
    },
    {
      id: 'bot-sharing',
      title: t('web.features.entries.bot-sharing.title', 'Scoped bot chat sharing'),
      description: t(
        'web.features.entries.bot-sharing.description',
        'Grant access to selected bot chats and choose who can send messages through the Dev CRM access policy.'
      ),
      group: 'bots',
      status: 'preview',
      location: t('web.features.entries.bot-sharing.location', 'Orca Dev · CRM access')
    },
    {
      id: 'google-hosted',
      title: t('web.features.entries.google-hosted.title', 'Orca-hosted Google connection'),
      description: t(
        'web.features.entries.google-hosted.description',
        'Orca-hosted sign-in for bot Google tools is listed as coming soon in the connection picker.'
      ),
      group: 'integrations',
      status: 'planned',
      location: t('web.features.entries.google-hosted.location', 'Bot Home · Connect Google')
    }
  ]
}

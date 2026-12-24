import type { Translate } from '@/i18n/use-translate'
import type { FeatureDefinition } from '@/web/routes/web-feature-definition'

export default function features(t: Translate): readonly FeatureDefinition[] {
  return [
    {
      id: 'native-chat',
      title: t('web.features.entries.native-chat.title', 'Claude and Codex chat'),
      description: t(
        'web.features.entries.native-chat.description',
        'Start a structured chat in a workspace, choose a supported model and review responses, tool calls and approvals.'
      ),
      group: 'chat',
      status: 'setup',
      location: t('web.features.entries.native-chat.location', 'Orca · Workspace tabs'),
      keywords: [
        t('web.features.entries.native-chat.keyword1', 'Claude Code'),
        t('web.features.entries.native-chat.keyword2', 'Codex'),
        t('web.features.entries.native-chat.keyword3', 'native chat'),
        t('web.features.entries.native-chat.keyword4', 'agent session')
      ]
    },
    {
      id: 'chat-composer',
      title: t('web.features.entries.chat-composer.title', 'Chat composer and context'),
      description: t(
        'web.features.entries.chat-composer.description',
        'Add files, images and context from the workspace, paste longer text, and queue messages when the host supports it.'
      ),
      group: 'chat',
      status: 'available',
      location: t('web.features.entries.chat-composer.location', 'Orca · Chat composer'),
      keywords: [
        t('web.features.entries.chat-composer.keyword1', 'attachment'),
        t('web.features.entries.chat-composer.keyword2', 'prompt'),
        t('web.features.entries.chat-composer.keyword3', 'paste'),
        t('web.features.entries.chat-composer.keyword4', 'queue')
      ]
    },
    {
      id: 'chat-rail',
      title: t('web.features.entries.chat-rail.title', 'Message rail'),
      description: t(
        'web.features.entries.chat-rail.description',
        'Jump between messages and expand the conversation rail to inspect message context.'
      ),
      group: 'chat',
      status: 'available',
      location: t('web.features.entries.chat-rail.location', 'Orca · Chat'),
      keywords: [
        t('web.features.entries.chat-rail.keyword1', 'Alt+P'),
        t('web.features.entries.chat-rail.keyword2', 'timeline'),
        t('web.features.entries.chat-rail.keyword3', 'message navigation')
      ]
    },
    {
      id: 'chat-history',
      title: t('web.features.entries.chat-history.title', 'Resume chat sessions'),
      description: t(
        'web.features.entries.chat-history.description',
        'Reopen supported sessions from workspace history and continue a conversation after reconnecting.'
      ),
      group: 'chat',
      status: 'available',
      location: t('web.features.entries.chat-history.location', 'Orca · Workspace chat')
    },
    {
      id: 'chat-permissions',
      title: t('web.features.entries.chat-permissions.title', 'Agent tool approvals'),
      description: t(
        'web.features.entries.chat-permissions.description',
        'Review permission requests and control which supported tools a chat can use.'
      ),
      group: 'chat',
      status: 'available',
      location: t('web.features.entries.chat-permissions.location', 'Orca · Chat')
    }
  ]
}

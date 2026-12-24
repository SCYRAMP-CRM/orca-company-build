import type { Translate } from '@/i18n/use-translate'
import type { FeatureDefinition } from '@/web/routes/web-feature-definition'

export default function features(t: Translate): readonly FeatureDefinition[] {
  return [
    {
      id: 'projects',
      title: t('web.features.entries.projects.title', 'Floors, folders and Git worktrees'),
      description: t(
        'web.features.entries.projects.description',
        'Add an existing folder or repository, create a folder from the Add Floor browser, and open isolated Git worktrees.'
      ),
      group: 'workspaces',
      status: 'available',
      location: t('web.features.entries.projects.location', 'Orca · Workspace list'),
      keywords: [
        t('web.features.entries.projects.keyword1', 'clone'),
        t('web.features.entries.projects.keyword2', 'new folder'),
        t('web.features.entries.projects.keyword3', 'floor setup')
      ]
    },
    {
      id: 'workspace-board',
      title: t('web.features.entries.workspace-board.title', 'Workspace board'),
      description: t(
        'web.features.entries.workspace-board.description',
        'See workspace and agent status in a board on profiles where the feature is enabled.'
      ),
      group: 'workspaces',
      status: 'preview',
      location: t('web.features.entries.workspace-board.location', 'Orca · Workspace list')
    },
    {
      id: 'activity',
      title: t('web.features.entries.activity.title', 'Activity inbox'),
      description: t(
        'web.features.entries.activity.description',
        'Follow agent attention, unread sessions, and activity from the workspace list.'
      ),
      group: 'workspaces',
      status: 'available',
      location: t('web.features.entries.activity.location', 'Orca · Activity')
    },
    {
      id: 'workspace-layout',
      title: t('web.features.entries.workspace-layout.title', 'Workspace tabs and pane splits'),
      description: t(
        'web.features.entries.workspace-layout.description',
        'Group terminal, chat, browser, editor and diff tabs. Split views to work side by side.'
      ),
      group: 'workbench',
      status: 'available',
      location: t('web.features.entries.workspace-layout.location', 'Orca · Workspace tabs')
    },
    {
      id: 'workspace-ports',
      title: t('web.features.entries.workspace-ports.title', 'Workspace ports'),
      description: t(
        'web.features.entries.workspace-ports.description',
        'Inspect listening services and open forwarded ports when the host supports forwarding.'
      ),
      group: 'workspaces',
      status: 'setup',
      location: t('web.features.entries.workspace-ports.location', 'Orca · Workspace ports'),
      keywords: [
        t('web.features.entries.workspace-ports.keyword1', 'forward'),
        t('web.features.entries.workspace-ports.keyword2', 'preview service')
      ]
    },
    {
      id: 'workspace-cleanup',
      title: t('web.features.entries.workspace-cleanup.title', 'Workspace cleanup rules'),
      description: t(
        'web.features.entries.workspace-cleanup.description',
        'Review the workspaces that match cleanup rules before running cleanup.'
      ),
      group: 'workspaces',
      status: 'available',
      location: t('web.features.entries.workspace-cleanup.location', 'Settings · Workspace cleanup')
    },
    {
      id: 'workbench-files',
      title: t('web.features.entries.workbench-files.title', 'File explorer and quick open'),
      description: t(
        'web.features.entries.workbench-files.description',
        'Browse, search and edit workspace files, including hidden files and Markdown.'
      ),
      group: 'workbench',
      status: 'available',
      location: t('web.features.entries.workbench-files.location', 'Orca · Workspace files'),
      keywords: [
        t('web.features.entries.workbench-files.keyword1', 'Monaco'),
        t('web.features.entries.workbench-files.keyword2', 'file tree'),
        t('web.features.entries.workbench-files.keyword3', 'search')
      ]
    },
    {
      id: 'source-control',
      title: t('web.features.entries.source-control.title', 'Git changes and commits'),
      description: t(
        'web.features.entries.source-control.description',
        'Inspect, stage, diff and commit changes from a Git worktree. Open linked reviews and follow checks.'
      ),
      group: 'workbench',
      status: 'available',
      location: t('web.features.entries.source-control.location', 'Orca · Source control')
    },
    {
      id: 'browser-use',
      title: t('web.features.entries.browser-use.title', 'Browser tabs and agent browser use'),
      description: t(
        'web.features.entries.browser-use.description',
        'Open pages in supported browser tabs and share selected elements or screenshots with an agent.'
      ),
      group: 'workbench',
      status: 'setup',
      location: t('web.features.entries.browser-use.location', 'Orca · Workspace browser'),
      keywords: [
        t('web.features.entries.browser-use.keyword1', 'browser annotations'),
        t('web.features.entries.browser-use.keyword2', 'design mode')
      ]
    },
    {
      id: 'spaces',
      title: t('web.features.entries.spaces.title', 'Spaces'),
      description: t(
        'web.features.entries.spaces.description',
        'Open shared Spaces where a connected account or host supports them.'
      ),
      group: 'workspaces',
      status: 'setup',
      location: t('web.features.entries.spaces.location', 'Orca · Space')
    }
  ]
}

import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { Floor, FloorHostSetup } from '../../../../../../shared/project/project-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { SettingsHeader } from '../../navigation/SettingsHeader'
import { SettingsSection } from '../../section-layout/SettingsSection'
import type { SettingsFloorTreeNode } from '../../navigation/settings-project-tree'
import type { SettingsFloorNavSection } from '../../navigation/SettingsProjectNavRow'
import { FloorSettingsOverviewPane } from './ProjectSettingsOverviewPane'

const repos: Repo[] = [
  {
    id: 'orca',
    path: '/Users/dev/code/orca',
    displayName: 'Orca',
    badgeColor: '#3b82f6',
    repoIcon: { type: 'lucide', name: 'Rocket' },
    addedAt: 1
  },
  {
    id: 'design-system',
    path: '/Users/dev/code/design-system',
    displayName: 'Design System',
    badgeColor: '#ec4899',
    repoIcon: { type: 'letters', text: 'DS' },
    addedAt: 2
  },
  {
    id: 'notes',
    path: '/Users/dev/Documents/notes',
    displayName: 'Product Notes',
    kind: 'folder',
    badgeColor: '#f59e0b',
    repoIcon: { type: 'emoji', emoji: '📝' },
    addedAt: 3
  },
  {
    id: 'api-local',
    path: '/Users/dev/work/acme-api',
    displayName: 'Acme API',
    badgeColor: '#10b981',
    repoIcon: { type: 'lucide', name: 'Braces' },
    addedAt: 4
  },
  {
    id: 'api-ssh',
    path: '/home/dev/acme-api',
    displayName: 'Acme API',
    connectionId: 'staging-box',
    badgeColor: '#10b981',
    repoIcon: { type: 'lucide', name: 'Braces' },
    addedAt: 5
  },
  {
    id: 'web-app',
    path: '/Users/dev/work/acme-web',
    displayName: 'Acme Web',
    badgeColor: '#8b5cf6',
    repoIcon: { type: 'lucide', name: 'Globe' },
    addedAt: 6
  }
]

function makeSetup(repo: Repo): FloorHostSetup {
  return {
    id: `setup-${repo.id}`,
    projectId: `proj-${repo.id}`,
    hostId: repo.connectionId ? `ssh:${repo.connectionId}` : 'local',
    repoId: repo.id,
    path: repo.path,
    displayName: repo.displayName,
    kind: repo.kind ?? 'git',
    setupState: 'ready',
    setupMethod: 'imported-existing-folder',
    createdAt: repo.addedAt,
    updatedAt: repo.addedAt
  }
}

function makeFloor(repo: Repo, members?: Floor['members']): Floor {
  return {
    id: `proj-${repo.id}`,
    displayName: repo.displayName,
    kind: repo.kind ?? 'git',
    badgeColor: repo.badgeColor,
    repoIcon: repo.repoIcon,
    members,
    sourceRepoIds: [repo.id],
    createdAt: repo.addedAt,
    updatedAt: repo.addedAt
  }
}

const floors: Floor[] = [
  makeFloor(repos[0]),
  makeFloor(repos[1]),
  makeFloor(repos[2]),
  makeFloor(repos[3], [
    { id: 'm1', displayName: 'acme-api', kind: 'git', repoId: 'api-local' },
    { id: 'm2', displayName: 'acme-shared', kind: 'git', repoId: 'api-local' },
    { id: 'm3', displayName: 'docs', kind: 'folder', repoId: 'api-local' }
  ]),
  makeFloor(repos[5])
]

const floorByRepoId = new Map<string, Floor>([
  ['orca', floors[0]],
  ['design-system', floors[1]],
  ['notes', floors[2]],
  ['api-local', floors[3]],
  ['web-app', floors[4]]
])

const repoSections: SettingsFloorNavSection[] = [
  {
    id: 'repo-orca',
    title: 'Orca',
    repoIcon: repos[0].repoIcon,
    badgeColor: repos[0].badgeColor,
    project: {
      selectionKey: 'proj-orca',
      project: floors[0],
      representativeRepoId: 'orca',
      setups: [makeSetup(repos[0])]
    }
  },
  {
    id: 'repo-design-system',
    title: 'Design System',
    repoIcon: repos[1].repoIcon,
    badgeColor: repos[1].badgeColor,
    project: {
      selectionKey: 'proj-design-system',
      project: floors[1],
      representativeRepoId: 'design-system',
      setups: [makeSetup(repos[1])]
    }
  },
  {
    id: 'repo-notes',
    title: 'Product Notes',
    repoIcon: repos[2].repoIcon,
    badgeColor: repos[2].badgeColor,
    project: {
      selectionKey: 'proj-notes',
      project: floors[2],
      representativeRepoId: 'notes',
      setups: [makeSetup(repos[2])]
    }
  },
  {
    id: 'repo-api-local',
    title: 'Acme API',
    repoIcon: repos[3].repoIcon,
    badgeColor: repos[3].badgeColor,
    project: {
      selectionKey: 'proj-api-local',
      project: floors[3],
      representativeRepoId: 'api-local',
      setups: [makeSetup(repos[3]), makeSetup(repos[4])]
    }
  },
  {
    id: 'repo-web-app',
    title: 'Acme Web',
    repoIcon: repos[5].repoIcon,
    badgeColor: repos[5].badgeColor,
    project: {
      selectionKey: 'proj-web-app',
      project: floors[4],
      representativeRepoId: 'web-app',
      setups: [makeSetup(repos[5])]
    }
  }
]

const floorTree: SettingsFloorTreeNode[] = [
  { kind: 'repo', section: repoSections[0], depth: 0 },
  { kind: 'repo', section: repoSections[1], depth: 0 },
  { kind: 'repo', section: repoSections[2], depth: 0 },
  {
    kind: 'group',
    group: {
      id: 'acme',
      name: 'Acme',
      parentPath: '/Users/dev/work',
      parentGroupId: null,
      createdFrom: 'folder-scan',
      tabOrder: 0,
      isCollapsed: false,
      color: null,
      createdAt: 1,
      updatedAt: 1
    },
    depth: 0,
    scriptsEntries: [],
    children: [
      { kind: 'repo', section: repoSections[3], depth: 1 },
      { kind: 'repo', section: repoSections[4], depth: 1 }
    ]
  }
]

export const populated = defineFixture({
  width: 820,
  render: () => (
    <div className="settings-view-shell bg-background">
      <SettingsHeader
        title="Project Settings"
        onRoot={() => {}}
        onParent={() => {}}
        onClose={() => {}}
      />
      <div className="mx-auto max-w-[784px] px-8 pt-6 pb-10">
        <SettingsSection
          id="project-settings"
          title="Project Settings"
          description="Choose a project to configure its repositories, secrets, hooks, and workspace defaults."
          forceVisible
        >
          <FloorSettingsOverviewPane
            projectTree={floorTree}
            repoSections={repoSections}
            repos={repos}
            projectByRepoId={floorByRepoId}
            onSelectSection={() => {}}
          />
        </SettingsSection>
      </div>
    </div>
  )
})

export const floorBreadcrumb = defineFixture({
  width: 820,
  render: () => (
    <div className="settings-view-shell bg-background">
      <SettingsHeader
        groupTitle="Project Settings"
        onGroup={() => {}}
        title="Orca"
        subPageTitle="Hooks & cleanup"
        onRoot={() => {}}
        onParent={() => {}}
        onClose={() => {}}
      />
    </div>
  )
})

import { FloorGroupHooksSection } from '../repository/hooks/ProjectGroupHooksSection'
import { RepoIconGlyph } from '../../repo/repo-icon'
import { projectGroupHookOwner } from '../../../../../shared/workspace-setup/hooks/workspace-hook-owner'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { showsFloorRuntimeSetting } from '../repository/runtime/project-runtime-setting-visibility'
import { getRepoHostIdentity } from '../../../../../shared/repository/repo-host-identity'
import { RepositoryPane } from '../repository/RepositoryPane'
import {
  formatFloorHeaderSummary,
  FloorSettingsOverviewPane
} from '../repository/project/ProjectSettingsOverviewPane'
import { SettingsSection } from '../section-layout/SettingsSection'
import { PROJECT_SETTINGS_SECTION_ID } from '../navigation/settings-navigation-types'
import {
  getSettingsEntryHostSelection,
  getSettingsFloorHostRepo
} from '../navigation/settings-project-list'
import { getSettingsGroupSectionId } from '../navigation/settings-project-tree'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsRenderContext } from './settings-render-context'

export function renderFloorSettingsSections(
  context: SettingsRenderContext,
  t: Translate = translate
): React.ReactNode {
  const { model, navigation, terminal, view, interactions, actions } = context
  return (
    <>
      <SettingsSection
        id={PROJECT_SETTINGS_SECTION_ID}
        title={t('settings.breadcrumb.projectSettings', 'Floor Settings')}
        description={t(
          'settings.projects.overviewDescription',
          'Choose a floor to configure its repositories, secrets, hooks, and workspace defaults.'
        )}
        searchEntries={navigation.getSectionSearchEntries(PROJECT_SETTINGS_SECTION_ID)}
      >
        {view.isSectionMounted(PROJECT_SETTINGS_SECTION_ID) ? (
          <FloorSettingsOverviewPane
            projectTree={view.projectTree}
            repoSections={view.repoNavSections}
            repos={model.repos}
            projectByRepoId={navigation.projectByRepoId}
            onSelectSection={(sectionId) => void actions.scrollToSection(sectionId)}
          />
        ) : null}
      </SettingsSection>
      {model.hookSettingsGroups.map((group) => {
        const owner = projectGroupHookOwner(group)
        if (!owner) {
          return null
        }
        const id = getSettingsGroupSectionId(owner.id)
        return (
          <SettingsSection
            key={id}
            id={id}
            title={group.settingsLabel ?? group.name}
            description={owner.path}
            searchEntries={navigation.getSectionSearchEntries(id)}
          >
            {view.isSectionMounted(id) ? (
              <FloorGroupHooksSection key={owner.id} group={group} />
            ) : null}
          </SettingsSection>
        )
      })}
      {model.settingsProjectList.map((settingsFloor) => {
        const repoSectionId = `repo-${settingsFloor.representativeRepoId}`
        const hostSelection = getSettingsEntryHostSelection(
          settingsFloor,
          model.settingsProjectHostSelection,
          model.settingsProjectSetupSelection
        )
        const repo = getSettingsFloorHostRepo(
          settingsFloor,
          model.repos,
          hostSelection.hostId,
          hostSelection.setupId
        )
        if (!repo) {
          return null
        }
        const repoHostIdentity = getRepoHostIdentity(repo)
        const repoHooksState = model.repoHooksMap[repoHostIdentity]
        const floor = navigation.projectByRepoId.get(repo.id) ?? settingsFloor.project

        const floorTitle = floor.displayName

        return (
          <SettingsSection
            key={repoSectionId}
            id={repoSectionId}
            title={
              <>
                <RepoIconGlyph
                  repoIcon={repo.repoIcon}
                  color={repo.badgeColor}
                  className="size-6 shrink-0 text-muted-foreground"
                  iconClassName="size-5"
                />
                <span>{floorTitle}</span>
              </>
            }
            description={formatFloorHeaderSummary(floor, repo, t)}
            searchEntries={navigation.getSectionSearchEntries(repoSectionId)}
          >
            {view.isSectionMounted(repoSectionId) ? (
              // Re-key by host so same-ID hosts cannot inherit drafts/effects.
              <RepositoryPane
                key={repoHostIdentity}
                repo={repo}
                yamlHooks={repoHooksState?.hooks ?? null}
                hasHooksFile={repoHooksState?.hasHooks ?? false}
                hooksInspectionReady={Boolean(repoHooksState)}
                mayNeedUpdate={repoHooksState?.mayNeedUpdate ?? false}
                updateRepo={model.updateRepo}
                removeProject={() => void model.removeProjectAllHosts(settingsFloor.setups)}
                project={floor}
                removalSetups={settingsFloor.setups}
                // Local projects live on this desktop, whichever host the Settings scope shows.
                isLocalWindowsProject={showsFloorRuntimeSetting(
                  repo,
                  terminal.localWslSupportedPlatform
                )}
                wslAvailable={terminal.localWindowsRuntimeCapabilities.wslAvailable}
                wslDistros={terminal.localWindowsRuntimeCapabilities.wslDistros}
                wslCapabilitiesLoading={terminal.localWindowsRuntimeCapabilities.isLoading}
                updateProject={(floorId, updates) =>
                  model.updateProject(floorId, updates, getRepoExecutionHostId(repo))
                }
                writeSourceControlAiSettings={interactions.writeSourceControlAiSettings}
                subPage={model.projectSubPage}
                onSubPageChange={model.setProjectSubPage}
              />
            ) : null}
          </SettingsSection>
        )
      })}
    </>
  )
}

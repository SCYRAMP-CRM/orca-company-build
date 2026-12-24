import type { Floor, FloorUpdateArgs } from '../../../../../../shared/project/project-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { OrcaHooks } from '../../../../../../shared/workspace-setup/orca-yaml-hook-types'
import { FloorMembersSection } from './ProjectMembersSection'
import { FloorEnvVarsSection } from './ProjectEnvVarsSection'
import { FloorSecretConnectorsSection } from './ProjectSecretConnectorsSection'
import { FloorSecretsSection } from './ProjectSecretsSection'

type FloorConfigurationSectionsProps = {
  repo: Repo
  project: Floor | null
  yamlHooks: OrcaHooks | null
  updateProject?: (floorId: string, updates: FloorUpdateArgs['updates']) => void | Promise<unknown>
  forceVisible?: boolean
}

export function FloorConfigurationSections({
  repo,
  project,
  yamlHooks,
  updateProject,
  forceVisible = false
}: FloorConfigurationSectionsProps): React.JSX.Element | null {
  if (!project || !updateProject) {
    return null
  }
  return (
    <>
      <FloorMembersSection
        repo={repo}
        project={project}
        updateProject={updateProject}
        forceVisible={forceVisible}
      />
      <FloorEnvVarsSection
        project={project}
        updateProject={updateProject}
        forceVisible={forceVisible}
      />
      <FloorSecretConnectorsSection
        project={project}
        updateProject={updateProject}
        forceVisible={forceVisible}
      />
      <FloorSecretsSection
        project={project}
        yamlHooks={yamlHooks}
        updateProject={updateProject}
        forceVisible={forceVisible}
      />
    </>
  )
}

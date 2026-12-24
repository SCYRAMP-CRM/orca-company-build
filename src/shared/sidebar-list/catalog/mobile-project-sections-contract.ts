import type { FloorGroup } from '../../project/groups/project-group-types'
import type { ProjectHostSetupProjection } from '../../project/host-setup/project-host-setup-projection'
import type {
  ProjectSectionProject,
  ProjectSectionSetup
} from '../sections/project-section-grouping'
import type { RepoIcon } from '../../repository/appearance/repo-icon'
import type { Repo } from '../../repository/repo-types'
import type { FloorOrderBy } from '../../ui-chrome/ui-chrome-types'

// Desktop owns the sidebar grouping inputs the phone must match.
export const MOBILE_PROJECT_SECTIONS_METHOD = 'mobileRelay.projectSections'

/** A sidebar repo as Project sections read it; never its hooks, credentials or AI settings. */
export type MobileFloorSectionRepo = Pick<Repo, 'id' | 'displayName' | 'path' | 'badgeColor'> &
  Partial<
    Pick<
      Repo,
      | 'addedAt'
      | 'connectionId'
      | 'executionHostId'
      | 'projectGroupId'
      | 'projectGroupOrder'
      | 'hiddenAt'
    >
  > & { repoIcon?: RepoIcon }

export type MobileFloorSectionCatalog = {
  /** Every repo the sidebar holds, across hosts, in its header order. */
  repos: MobileFloorSectionRepo[]
  projects: ProjectSectionProject[]
  setups: ProjectSectionSetup[]
  projectOrderBy: FloorOrderBy
  /** Every host's project groups, which the phone nests projects and folder workspaces under; older desktops omit it. */
  projectGroups?: FloorGroup[]
}

/** Null until a desktop window has published its sidebar catalog. */
export type MobileFloorSectionsResult = { catalog: MobileFloorSectionCatalog | null }

function sectionRepo(repo: Repo): MobileFloorSectionRepo {
  return {
    id: repo.id,
    displayName: repo.displayName,
    path: repo.path,
    badgeColor: repo.badgeColor,
    addedAt: repo.addedAt,
    ...(repo.connectionId !== undefined ? { connectionId: repo.connectionId } : {}),
    ...(repo.executionHostId ? { executionHostId: repo.executionHostId } : {}),
    // Why: the phone's list files a project under its group, in the group's order.
    ...(repo.projectGroupId ? { projectGroupId: repo.projectGroupId } : {}),
    ...(typeof repo.projectGroupOrder === 'number'
      ? { projectGroupOrder: repo.projectGroupOrder }
      : {}),
    // Why: a reader must drop a hidden project's header and rows, as the sidebar does.
    ...(typeof repo.hiddenAt === 'number' ? { hiddenAt: repo.hiddenAt } : {}),
    // Exclude uploaded data URLs: each repo icon can add hundreds of KB to every read.
    ...(repo.repoIcon && !(repo.repoIcon.type === 'image' && repo.repoIcon.src.startsWith('data:'))
      ? { repoIcon: repo.repoIcon }
      : {})
  }
}

/** The sidebar's repos, in its order, and the projection its project-header selector produced. */
export function buildMobileFloorSectionCatalog(
  repos: readonly Repo[],
  projection: ProjectHostSetupProjection,
  floorOrderBy: FloorOrderBy,
  floorGroups?: readonly FloorGroup[]
): MobileFloorSectionCatalog {
  return {
    repos: repos.map(sectionRepo),
    projects: projection.projects.map(({ id, displayName }) => ({ id, displayName })),
    setups: projection.setups.map((setup) => ({
      id: setup.id,
      projectId: setup.projectId,
      hostId: setup.hostId,
      repoId: setup.repoId,
      path: setup.path,
      displayName: setup.displayName,
      setupMethod: setup.setupMethod,
      ...(setup.kind ? { kind: setup.kind } : {}),
      ...(setup.connectionId !== undefined ? { connectionId: setup.connectionId } : {}),
      ...(setup.executionHostId ? { executionHostId: setup.executionHostId } : {})
    })),
    projectOrderBy: floorOrderBy,
    // Why: like repos, groups reach phones without their hook commands.
    ...(floorGroups
      ? { projectGroups: floorGroups.map(({ hookSettings: _hooks, ...group }) => group) }
      : {})
  }
}

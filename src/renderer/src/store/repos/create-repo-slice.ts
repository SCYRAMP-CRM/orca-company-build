import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { RepoSlice } from './repo-state'
import { createRepoCatalogActions } from './repo-catalog-actions'
import { createRuntimeRepoCatalogActions } from './runtime-repo-catalog-actions'
import { createAllHostRepoCatalogActions } from './all-host-repo-catalog-actions'
import { createFloorGroupCatalogActions } from '../project-groups/project-group-catalog-actions'
import { createFolderWorkspaceCatalogActions } from '../folder-workspaces/folder-workspace-catalog-actions'
import { createFolderPathStatusActions } from '../folder-workspaces/folder-path-status-actions'
import { createNestedRepositoryActions } from '../project-groups/nested-repository-operations'
import { createFloorGroupMutationActions } from '../project-groups/project-group-mutations'
import { createFloorGroupBatchUpdateAction } from '../project-groups/project-group-batch-update'
import { createFolderWorkspaceMutationActions } from '../folder-workspaces/folder-workspace-mutations'
import { createRepoAddActions } from './repo-add-actions'
import { createFloorHostSetupActions } from '../projects/project-host-setup-actions'
import { createRepoRemovalActions } from './repo-removal'
import { createFloorUpdateActions } from '../projects/project-update'
import { createRepoUpdateActions } from './repo-update'
import { createRepoOrderingActions } from './repo-ordering'
import { fetchWslMovedFloors } from './wsl-moved-projects'
import { seedReposFromHostCatalogSnapshots } from './host-repo-catalog-seed'

export const createRepoSlice: StateCreator<AppState, [], [], RepoSlice> = (set, get) => {
  const repoCatalogActions = createRepoCatalogActions(set, get)
  const runtimeRepoCatalogActions = createRuntimeRepoCatalogActions(set, get)
  const allHostRepoCatalogActions = createAllHostRepoCatalogActions(set, get)
  const floorGroupCatalogActions = createFloorGroupCatalogActions(set, get)
  const folderWorkspaceCatalogActions = createFolderWorkspaceCatalogActions(set, get)
  const folderPathStatusActions = createFolderPathStatusActions(set, get)
  const nestedRepositoryOperations = createNestedRepositoryActions(set, get)
  const floorGroupMutations = createFloorGroupMutationActions(set, get)
  const folderWorkspaceMutations = createFolderWorkspaceMutationActions(set, get)
  const repoAddActions = createRepoAddActions(set, get)
  const floorHostSetupActions = createFloorHostSetupActions(set, get)
  const repoRemoval = createRepoRemovalActions(set, get)
  const floorUpdate = createFloorUpdateActions(set, get)
  const repoUpdate = createRepoUpdateActions(set, get)
  const repoOrdering = createRepoOrderingActions(set, get)
  return {
    repos: [],
    projects: [],
    projectHostSetups: [],
    projectGroups: [],
    folderWorkspaces: [],
    repoCatalogByHost: {},
    folderWorkspaceCatalogByHost: {},
    wslMovedProjects: [],
    fetchWslMovedProjects: () => fetchWslMovedFloors(set, get),
    seedReposFromHostCatalogSnapshots: () => seedReposFromHostCatalogSnapshots(set, get),
    folderWorkspacePathStatuses: {},
    floatingWorkspacePath: null,
    setFloatingWorkspacePath: (path) =>
      set((s) => (s.floatingWorkspacePath === path ? s : { floatingWorkspacePath: path })),
    activeRepoId: null,
    reposFetchGeneration: 0,
    pendingSshRepoReadoptions: [],
    recordSshRepoReadoptions: repoCatalogActions.recordSshRepoReadoptions,
    fetchRepos: repoCatalogActions.fetchRepos,
    fetchRuntimeEnvironmentRepos: runtimeRepoCatalogActions.fetchRuntimeEnvironmentRepos,
    fetchReposForAllHosts: allHostRepoCatalogActions.fetchReposForAllHosts,
    awaitLocalRepoCatalogSettlement: repoCatalogActions.awaitLocalRepoCatalogSettlement,
    fetchProjectGroups: floorGroupCatalogActions.fetchProjectGroups,
    fetchProjectGroupsForAllHosts: floorGroupCatalogActions.fetchProjectGroupsForAllHosts,
    fetchFolderWorkspaces: folderWorkspaceCatalogActions.fetchFolderWorkspaces,
    fetchFolderWorkspacesForAllHosts:
      folderWorkspaceCatalogActions.fetchFolderWorkspacesForAllHosts,
    getFolderWorkspacePathStatusCacheKey:
      folderPathStatusActions.getFolderWorkspacePathStatusCacheKey,
    getFreshFolderWorkspacePathStatus: folderPathStatusActions.getFreshFolderWorkspacePathStatus,
    fetchFolderWorkspacePathStatus: folderPathStatusActions.fetchFolderWorkspacePathStatus,
    scanNestedRepos: nestedRepositoryOperations.scanNestedRepos,
    cancelNestedRepoScan: nestedRepositoryOperations.cancelNestedRepoScan,
    importNestedRepos: nestedRepositoryOperations.importNestedRepos,
    createProjectGroup: floorGroupMutations.createProjectGroup,
    createFolderWorkspace: folderWorkspaceMutations.createFolderWorkspace,
    updateFolderWorkspace: folderWorkspaceMutations.updateFolderWorkspace,
    deleteFolderWorkspace: folderWorkspaceMutations.deleteFolderWorkspace,
    updateProjectGroup: floorGroupMutations.updateProjectGroup,
    updateProjectGroups: createFloorGroupBatchUpdateAction(set, get),
    deleteProjectGroup: floorGroupMutations.deleteProjectGroup,
    deleteProjectGroupWithContainedProjects:
      floorGroupMutations.deleteProjectGroupWithContainedProjects,
    moveProjectToGroup: floorGroupMutations.moveProjectToGroup,
    addRepoPath: repoAddActions.addRepoPath,
    setupProjectExistingFolder: floorHostSetupActions.setupProjectExistingFolder,
    createProjectHostSetup: floorHostSetupActions.createProjectHostSetup,
    updateProjectHostSetup: floorHostSetupActions.updateProjectHostSetup,
    deleteProjectHostSetup: floorHostSetupActions.deleteProjectHostSetup,
    setupProjectClone: floorHostSetupActions.setupProjectClone,
    addRepo: repoAddActions.addRepo,
    addNonGitFolder: repoAddActions.addNonGitFolder,
    removeProject: repoRemoval.removeProject,
    updateProject: floorUpdate.updateProject,
    updateRepo: repoUpdate.updateRepo,
    setActiveRepo: repoOrdering.setActiveRepo,
    reorderRepos: repoOrdering.reorderRepos
  }
}

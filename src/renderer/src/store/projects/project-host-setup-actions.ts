import { deleteFloorChatDrafts } from '../slices/worktrees/teardown/removed-worktree-chat-drafts'
import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import type { AppState } from '../types'
import type {
  FloorHostSetupCreateResult,
  FloorHostSetupDeleteResult,
  FloorHostSetupResult,
  FloorHostSetupUpdateResult
} from '../../../../shared/project/project-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { omitSparsePresetsForRepos } from '../slices/worktrees/create/sparse-presets'
import { repoMatchesHostIdentity } from '../repos/repo-host-identity'
import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import { translate } from '@/i18n/i18n'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RepoSlice } from '../repos/repo-state'
import { ERROR_TOAST_DURATION } from '../repos/repo-state'
import { adoptFromEndpoint } from '../host-catalog/endpoint-catalog-adoption'
import { normalizeFloorRow } from '../../../../shared/project/catalog/project-catalog-row-normalization'
import {
  assertNotSshFloorHost,
  assertFloorHostSetupMutationRuntimeCapabilities,
  getFloorSetupRuntimeTarget,
  isSameFloorHostSetup,
  prepareFloorHostSetupMutation,
  upsertFloorHostSetup
} from './project-host-routing'
import { toastFloorAddFailure } from './project-add-failure-toast'
import { upsertFloorKeepingLocalName } from '../../../../shared/project/catalog/project-compatibility-merge'

export function createFloorHostSetupActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<
  RepoSlice,
  | 'setupProjectExistingFolder'
  | 'createProjectHostSetup'
  | 'updateProjectHostSetup'
  | 'deleteProjectHostSetup'
  | 'setupProjectClone'
> {
  return {
    setupProjectExistingFolder: async (args) => {
      try {
        assertNotSshFloorHost(get(), args.hostId)
        const target = getFloorSetupRuntimeTarget(args.hostId)
        await assertFloorHostSetupMutationRuntimeCapabilities(target)
        const floorProviderIdentity =
          args.projectProviderIdentity ??
          get().projects.find((floor) => floor.id === args.projectId)?.providerIdentity
        // Why: the target host may not have a project record yet; carry the selected source-host identity across the boundary.
        const setupArgs = floorProviderIdentity
          ? { ...args, projectProviderIdentity: floorProviderIdentity }
          : args
        const result =
          target.kind === 'local'
            ? await window.api.projects.setupExistingFolder(setupArgs)
            : (
                await callRuntimeRpc<{ result: FloorHostSetupResult }>(
                  target,
                  'projectHostSetup.setupExistingFolder',
                  setupArgs,
                  { timeoutMs: 15_000 }
                )
              ).result
        const repo = adoptFromEndpoint(target, {
          kind: 'repo',
          row: result.repo
        })
        const repoHostId = getRepoExecutionHostId(repo)
        const setup = adoptFromEndpoint(target, {
          kind: 'projectHostSetup',
          row: result.setup
        })
        const floor = normalizeFloorRow(result.project)
        set((s) => {
          const nextRepos = s.repos.some((entry) =>
            repoMatchesHostIdentity(entry, repo.id, repoHostId)
          )
            ? s.repos.map((entry) =>
                repoMatchesHostIdentity(entry, repo.id, repoHostId) ? repo : entry
              )
            : [...s.repos, repo]
          const nextFloors = upsertFloorKeepingLocalName(s.projects, floor, nextRepos)
          const nextSetups = upsertFloorHostSetup(s.projectHostSetups, setup)
          return {
            repos: nextRepos,
            projects: nextFloors,
            projectHostSetups: nextSetups
          }
        })
        toast.success(translate('auto.store.slices.repos.8bb3ad7935', 'Floor added'), {
          description: repo.displayName
        })
        return { ...result, project: floor, repo, setup }
      } catch (err) {
        console.error('Failed to set up project on host:', err)
        toastFloorAddFailure(err)
        return null
      }
    },

    createProjectHostSetup: async (args) => {
      try {
        const target = getFloorSetupRuntimeTarget(args.hostId)
        await assertFloorHostSetupMutationRuntimeCapabilities(target)
        const result =
          target.kind === 'local'
            ? await window.api.projects.createHostSetup(args)
            : (
                await callRuntimeRpc<{ result: FloorHostSetupCreateResult }>(
                  target,
                  'projectHostSetup.create',
                  args,
                  { timeoutMs: 15_000 }
                )
              ).result
        const setup = adoptFromEndpoint(target, {
          kind: 'projectHostSetup',
          row: result.setup
        })
        const floor = normalizeFloorRow(result.project)
        set((s) => ({
          projects: upsertFloorKeepingLocalName(s.projects, floor, s.repos),
          projectHostSetups: upsertFloorHostSetup(s.projectHostSetups, setup)
        }))
        return { project: floor, setup }
      } catch (err) {
        console.error('Failed to create project host setup:', err)
        const message = err instanceof Error ? err.message : String(err)
        toast.error(translate('auto.store.slices.repos.c6e022ddfc', 'Failed to add floor'), {
          description: message,
          duration: ERROR_TOAST_DURATION
        })
        return null
      }
    },

    updateProjectHostSetup: async (args) => {
      try {
        const { target, hostArgs } = await prepareFloorHostSetupMutation(
          get().projectHostSetups,
          args
        )
        const result =
          target.kind === 'local'
            ? await window.api.projects.updateHostSetup(hostArgs)
            : (
                await callRuntimeRpc<{ result: FloorHostSetupUpdateResult }>(
                  target,
                  'projectHostSetup.update',
                  hostArgs,
                  { timeoutMs: 15_000 }
                )
              ).result
        const setup = adoptFromEndpoint(target, {
          kind: 'projectHostSetup',
          row: result.setup
        })
        const floor = normalizeFloorRow(result.project)
        const repo = result.repo
          ? adoptFromEndpoint(target, { kind: 'repo', row: result.repo })
          : undefined
        const repoHostId = repo ? getRepoExecutionHostId(repo) : null
        set((s) => {
          const nextRepos = repo
            ? s.repos.some((entry) => repoMatchesHostIdentity(entry, repo.id, repoHostId!))
              ? s.repos.map((entry) =>
                  repoMatchesHostIdentity(entry, repo.id, repoHostId!) ? repo : entry
                )
              : [...s.repos, repo]
            : s.repos
          return {
            repos: nextRepos,
            projects: upsertFloorKeepingLocalName(s.projects, floor, nextRepos),
            projectHostSetups: upsertFloorHostSetup(s.projectHostSetups, setup)
          }
        })
        return { ...result, project: floor, repo, setup }
      } catch (err) {
        console.error('Failed to update project host setup:', err)
        const message = err instanceof Error ? err.message : String(err)
        toast.error(translate('auto.store.slices.repos.c6e022ddfc', 'Failed to add floor'), {
          description: message,
          duration: ERROR_TOAST_DURATION
        })
        return null
      }
    },

    deleteProjectHostSetup: async (args) => {
      try {
        const { target, hostArgs } = await prepareFloorHostSetupMutation(
          get().projectHostSetups,
          args
        )
        const result =
          target.kind === 'local'
            ? await window.api.projects.deleteHostSetup(hostArgs)
            : (
                await callRuntimeRpc<{ result: FloorHostSetupDeleteResult }>(
                  target,
                  'projectHostSetup.delete',
                  hostArgs,
                  { timeoutMs: 15_000 }
                )
              ).result
        const repo = result.repo
          ? adoptFromEndpoint(target, { kind: 'repo', row: result.repo })
          : undefined
        const repoHostId = repo ? getRepoExecutionHostId(repo) : null
        if (repo && repoHostId) {
          deleteFloorChatDrafts(repo.id, repoHostId)
        }
        const removedSetup = adoptFromEndpoint(target, {
          kind: 'projectHostSetup',
          row: result.setup
        })
        set((s) => {
          const floorHostSetups = s.projectHostSetups.filter(
            (setup) => !isSameFloorHostSetup(setup, removedSetup)
          )
          const repos =
            repo && repoHostId
              ? s.repos.filter((entry) => !repoMatchesHostIdentity(entry, repo.id, repoHostId))
              : s.repos
          const floors =
            repo && !floorHostSetups.some((setup) => setup.projectId === result.project.id)
              ? s.projects.filter((floor) => floor.id !== result.project.id)
              : s.projects
          const survivingRepoIds = new Set(repos.map((r) => r.id))
          const removedRepoIds = s.repos.filter((r) => !survivingRepoIds.has(r.id)).map((r) => r.id)
          return {
            repos,
            projects: floors,
            projectHostSetups: floorHostSetups,
            ...omitSparsePresetsForRepos(s, removedRepoIds)
          }
        })
        return { ...result, repo }
      } catch (err) {
        console.error('Failed to delete project host setup:', err)
        const message = err instanceof Error ? err.message : String(err)
        toast.error(
          translate('auto.store.slices.repos.removeProjectFailed', 'Failed to remove floor'),
          {
            description: message,
            duration: ERROR_TOAST_DURATION
          }
        )
        return null
      }
    },

    setupProjectClone: async (args) => {
      try {
        assertNotSshFloorHost(get(), args.hostId)
        const target = getFloorSetupRuntimeTarget(args.hostId)
        await assertFloorHostSetupMutationRuntimeCapabilities(target)
        const repo =
          target.kind === 'local'
            ? await window.api.repos.clone({
                url: args.url,
                destination: args.destination,
                folderName: args.folderName
              })
            : (
                await callRuntimeRpc<{ repo: Repo }>(
                  target,
                  'repo.clone',
                  {
                    url: args.url,
                    destination: args.destination,
                    folderName: args.folderName
                  },
                  // Cloning is the user's act: it may wake an idle-stopped WSL host (#46567).
                  { timeoutMs: 10 * 60_000, wake: true }
                )
              ).repo
        return await get().setupProjectExistingFolder({
          projectId: args.projectId,
          hostId: args.hostId,
          path: repo.path,
          kind: 'git',
          displayName: args.displayName,
          setupMethod: 'cloned'
        })
      } catch (err) {
        console.error('Failed to clone project on host:', err)
        toastFloorAddFailure(err)
        return null
      }
    }
  }
}

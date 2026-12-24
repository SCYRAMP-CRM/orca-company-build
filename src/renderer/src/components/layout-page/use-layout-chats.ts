import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { listLayoutChats, type LayoutCatalog, type LayoutChatRow } from './layout-model'

/** Names for the workspaces a chat can live in: git workspaces (with their project) and folder workspaces. */
export function useLayoutCatalog(): LayoutCatalog {
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const repos = useAppStore((state) => state.repos)
  const folderWorkspaces = useAppStore((state) => state.folderWorkspaces)
  return useMemo(() => {
    const projectOf = new Map<string, string>()
    for (const repo of repos ?? []) {
      projectOf.set(repo.id, repo.displayName)
    }
    const names = new Map<string, { name: string; project: string | null }>()
    for (const repoId of Object.keys(worktreesByRepo ?? {})) {
      for (const worktree of worktreesByRepo[repoId] ?? []) {
        names.set(worktree.id, {
          name: worktree.displayName || worktree.id,
          project: projectOf.get(repoId) ?? null
        })
      }
    }
    for (const folder of folderWorkspaces ?? []) {
      names.set(folder.id, { name: folder.name, project: null })
    }
    return { workspaceName: (worktreeId: string) => names.get(worktreeId) ?? null }
  }, [worktreesByRepo, repos, folderWorkspaces])
}

/** Every chat of every workspace this window knows. */
export function useLayoutChats(): LayoutChatRow[] {
  const tabsByWorktree = useAppStore((state) => state.unifiedTabsByWorktree)
  const catalog = useLayoutCatalog()
  return useMemo(() => listLayoutChats(tabsByWorktree, catalog), [tabsByWorktree, catalog])
}

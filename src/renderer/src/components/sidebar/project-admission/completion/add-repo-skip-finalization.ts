import {
  revealRepoInFloorFilter,
  type FloorFilterRevealState
} from '../../worktree-list/controls/project-filter-reveal'

export type AddRepoSkipFinalizationState = FloorFilterRevealState & {
  activeRepoId: string | null
  showActiveOnly: boolean
  setActiveRepo: (repoId: string | null) => void
  setShowActiveOnly: (value: boolean) => void
}

export function finalizeImportedRepoAfterSkip(
  state: AddRepoSkipFinalizationState,
  importedRepoId: string
): void {
  // Skip avoids workspace creation/activation; it must still reveal the imported project through sidebar filters.
  if (state.activeRepoId !== importedRepoId) {
    state.setActiveRepo(importedRepoId)
  }
  revealRepoInFloorFilter(state, importedRepoId)
  if (state.showActiveOnly) {
    state.setShowActiveOnly(false)
  }
}

import type { PausedLocalPathAdd } from '../dialog/add-repo-local-path-batch'
import type { NestedFloorReporter } from './useAddRepoNestedReviewState'

/** Reports the added projects once ready resolves, and null if it throws, so the wait always settles. */
export async function reportAfterGitRepoReady(
  reportFloor: NestedFloorReporter | null,
  ready: () => Promise<unknown>,
  added: PausedLocalPathAdd
): Promise<void> {
  let settled = false
  try {
    await ready()
    settled = true
  } finally {
    reportFloor?.(settled ? added : null)
  }
}

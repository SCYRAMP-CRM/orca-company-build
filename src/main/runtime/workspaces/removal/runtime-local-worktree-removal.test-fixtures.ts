import { onTestFinished, vi } from 'vitest'
import * as windowsRemoval from '../../../git/worktrees/removal/windows-worktree-removal'

/** The Git path renames leftovers to trash. Native Windows deletion never reaches that race. */
export function useGitRemovalForTrashRecovery(): void {
  if (process.platform !== 'win32') {
    return
  }
  const strategy = vi.spyOn(windowsRemoval, 'usesNativeWindowsRemoval').mockReturnValue(false)
  onTestFinished(() => strategy.mockRestore())
}

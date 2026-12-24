import { ipcRenderer } from 'electron'
import type {
  WslDriveFloorConversionResult,
  WslDriveFloorPreview,
  WslDriveFloorTarget
} from '../../../shared/wsl-move/wsl-drive-project-types'
import type {
  WslDriveFloorWorktreeRepairRequest,
  WslWorktreeRepairResult
} from '../../../shared/wsl-move/wsl-worktree-repair-types'

/** Converting a WSL project on a Windows drive to Windows Git or Windows; main gates every call. */
export type WslDriveFloorApi = {
  /** `target` defaults to `windows-git`. */
  preview: (floorId: string, target?: WslDriveFloorTarget) => Promise<WslDriveFloorPreview>
  /** Checks again and prepares the repo; the caller saves the returned runtime preference. */
  convert: (request: {
    projectId: string
    alignLineEndings: boolean
    target?: WslDriveFloorTarget
  }) => Promise<WslDriveFloorConversionResult>
  /** Git for Windows repairs the worktrees WSL Git recorded; the caller checks again after. */
  repairWorktrees: (request: WslDriveFloorWorktreeRepairRequest) => Promise<WslWorktreeRepairResult>
  /** After a `windows` conversion is saved: the opt-in `core.autocrlf` write; returns aligned repo ids. */
  alignLineEndings: (floorId: string) => Promise<string[]>
  /** Each drive letter's known share (null: a local disk); `letters` not yet known are classified without reading them. */
  mappedDrives: (letters: readonly string[]) => Promise<{ letter: string; share: string | null }[]>
}

export const wslDriveFloorApi: WslDriveFloorApi = {
  preview: (floorId, target) => ipcRenderer.invoke('wslDriveProject:preview', floorId, target),
  convert: (request) => ipcRenderer.invoke('wslDriveProject:convert', request),
  repairWorktrees: (request) => ipcRenderer.invoke('wslDriveProject:repairWorktrees', request),
  alignLineEndings: (floorId) => ipcRenderer.invoke('wslDriveProject:alignLineEndings', floorId),
  mappedDrives: (letters) => ipcRenderer.invoke('wslDriveProject:mappedDrives', letters)
}

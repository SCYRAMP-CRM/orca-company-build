// WSL-runtime Windows-drive project -> Windows Git (D1c) or Windows; off Windows, or Windows Git with the WSL hosts gate closed, refused.
import { ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { registerWslDriveUncConversionHandlers } from './wsl-drive-unc-conversion-handlers'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { readWorktreeLinks } from './wsl-drive-worktree-links'
import { resolveLocalFloorRuntimeForFloor } from '../../workspaces/execution-host/local-project-runtime-resolution'
import { wslHostsOptedIn } from '../../wsl/host-lifecycle/wsl-host-gate'
import type { WslDriveFloorTarget } from '../../../shared/wsl-move/wsl-drive-project-types'
import {
  isWslMappedDriveLastKnownInWsl,
  wslMappedDriveAnswers
} from '../../wsl/filesystem/wsl-mapped-drive-last-known'
import {
  alignWslDriveFloorLineEndings,
  convertWslDriveFloorToWindowsGit,
  previewWslDriveFloorWindowsGit,
  type WslDriveFloorDeps
} from '../../wsl/filesystem/wsl-drive-project-windows-git'
import {
  classifyDriveLetters,
  settledDriveLetterKinds
} from '../../wsl/filesystem/drive-letter-kinds'
import { noWslForMappedDrives } from '../../wsl/filesystem/wsl-mapped-drive-verification'
import { repairWslDriveFloorWorktrees } from '../../wsl/filesystem/wsl-drive-project-worktree-repair'

export const WSL_DRIVE_PROJECT_HANDLER_CHANNELS = [
  'wslDriveProject:preview',
  'wslDriveProject:convert',
  'wslDriveProject:repairWorktrees',
  'wslDriveProject:alignLineEndings',
  'wslDriveProject:mappedDrives'
] as const

export function registerWslDriveFloorHandlers(store: Store, runtime: OrcaRuntimeService): void {
  for (const channel of WSL_DRIVE_PROJECT_HANDLER_CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  registerWslDriveUncConversionHandlers(store, runtime)
  registerWindowsTargetHandlers(store)
  ipcMain.handle('wslDriveProject:preview', async (_event, floorId: unknown, target: unknown) => {
    const parsedTarget = readTarget(target)
    return previewWslDriveFloorWindowsGit(
      gatedDeps(store, parsedTarget),
      requireId(floorId),
      parsedTarget
    )
  })
  ipcMain.handle('wslDriveProject:convert', async (_event, args: unknown) => {
    const request = typeof args === 'object' && args !== null ? args : {}
    const alignLineEndings = 'alignLineEndings' in request && request.alignLineEndings === true
    const target = readTarget('target' in request ? request.target : undefined)
    return convertWslDriveFloorToWindowsGit(
      gatedDeps(store, target),
      requireId('projectId' in request ? request.projectId : undefined),
      { alignLineEndings, target }
    )
  })
  // A user's click only; Git for Windows rewrites just the named worktrees' links.
  ipcMain.handle('wslDriveProject:repairWorktrees', async (_event, args: unknown) => {
    const request = typeof args === 'object' && args !== null ? args : {}
    const target = readTarget('target' in request ? request.target : undefined)
    return repairWslDriveFloorWorktrees(gatedDeps(store, target), {
      projectId: requireId('projectId' in request ? request.projectId : undefined),
      repoId: requireId('repoId' in request ? request.repoId : undefined)
    })
  })
}

function registerWindowsTargetHandlers(store: Store): void {
  ipcMain.handle('wslDriveProject:alignLineEndings', async (_event, floorId: unknown) =>
    alignWslDriveFloorLineEndings(gatedDeps(store, 'windows'), requireId(floorId))
  )
  // Never reads a drive: reading one mapped to a distro share would boot the distro.
  ipcMain.handle('wslDriveProject:mappedDrives', async (_event, letters: unknown) => {
    // The classifier's own answer first: it keeps another machine's share, saved answers keep only WSL.
    const classified = settledDriveLetterKinds()
    const known = [
      ...classified,
      ...wslMappedDriveAnswers()
        .filter((answer) => !classified.some((kind) => kind.letter === answer.letter))
        .map(({ letter, share }) => ({ letter, share }))
    ]
    const unknown = (Array.isArray(letters) ? letters : [])
      .filter((letter): letter is string => typeof letter === 'string')
      .map((letter) => letter.toUpperCase())
      .filter((letter) => !known.some((answer) => answer.letter === letter))
    // No WSL here: no unanswered drive can map into a distro, so each is answered as a Windows
    // drive (the open-time ask can offer "Use Windows") and nothing is classified.
    if (noWslForMappedDrives()) {
      return [...known, ...[...new Set(unknown)].map((letter) => ({ letter, share: null }))]
    }
    return [...known, ...(unknown.length > 0 ? await classifyDriveLetters(unknown) : [])]
  })
}

function requireId(value: unknown): string {
  if (typeof value !== 'string' || !value) {
    throw new Error('wsl_drive_project_invalid_args')
  }
  return value
}

function readTarget(value: unknown): WslDriveFloorTarget {
  return value === 'windows' ? 'windows' : 'windows-git'
}

function gatedDeps(store: Store, target: WslDriveFloorTarget): WslDriveFloorDeps {
  if (process.platform !== 'win32') {
    throw new Error('wsl_drive_project_unavailable')
  }
  // Windows Git under WSL agents is a WSL-hosts feature; leaving WSL for Windows needs no host.
  if (target === 'windows-git' && !wslHostsOptedIn(store.getSettings())) {
    throw new Error('wsl_drive_project_unavailable')
  }
  return {
    getProjects: () => store.getProjects(),
    getRepos: () => store.getRepos(),
    resolveRuntime: (floor) => {
      const runtime = resolveLocalFloorRuntimeForFloor(store, floor)
      if (!runtime) {
        throw new Error('wsl_drive_project_runtime_unresolved')
      }
      return runtime
    },
    // Host Git on purpose: this checks whether Git for Windows can take the project over.
    runWindowsGit: async (args, cwd) =>
      (await gitExecFileAsync(args, { cwd, hostGit: true })).stdout,
    readWorktreeLinks,
    driveMapsIntoWsl: (path) => isWslMappedDriveLastKnownInWsl(path.slice(0, 1))
  }
}

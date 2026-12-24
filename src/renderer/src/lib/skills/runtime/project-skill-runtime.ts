// COMPAT(wsl-bridge): removed when WSL runs as an orcad host.
import type { FloorExecutionRuntimeResolution } from '../../../../../shared/execution-host/project-execution-runtime'
import type { SkillDiscoveryTarget } from '../../../../../shared/skills/discovery/skills'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { resolveWindowsShellStartupFamily } from '../../../../../shared/shell/launch/windows-terminal-shell'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type FloorAgentSkillRuntime = {
  runtime: 'host' | 'wsl'
  wslDistro?: string | null
  label: string
}

export function getFloorSkillDiscoveryTarget(
  floorRuntime: FloorExecutionRuntimeResolution | undefined
): SkillDiscoveryTarget | undefined {
  return floorRuntime ? { projectRuntime: floorRuntime } : undefined
}

export function getFloorAgentSkillRuntime(
  floorRuntime: FloorExecutionRuntimeResolution | undefined,
  currentPlatform: NodeJS.Platform,
  t?: Translate
): FloorAgentSkillRuntime | undefined {
  if (!floorRuntime) {
    return undefined
  }

  if (floorRuntime.status === 'repair-required') {
    return getWslAgentSkillRuntime(floorRuntime.repair.preferredRuntime.distro, t)
  }

  if (floorRuntime.runtime.kind === 'wsl') {
    return getWslAgentSkillRuntime(floorRuntime.runtime.distro, t)
  }

  return {
    runtime: 'host',
    label: currentPlatform === 'win32' ? 'Windows' : 'This device'
  }
}

export function getFloorAgentSkillTerminalShellOverride(
  currentPlatform: NodeJS.Platform,
  settings: Pick<GlobalSettings, 'terminalWindowsShell'> | null | undefined,
  runtime: FloorAgentSkillRuntime | undefined
): string | undefined {
  if (currentPlatform !== 'win32') {
    return undefined
  }
  if (runtime?.runtime === 'wsl') {
    return 'powershell.exe'
  }
  // POSIX-family Windows shells (WSL/Git Bash) would mangle generated PowerShell/cmd skill wrappers.
  return resolveWindowsShellStartupFamily(settings?.terminalWindowsShell) === 'posix'
    ? 'powershell.exe'
    : undefined
}

export function getFloorSkillInstallDisabledReason(
  floorRuntime: FloorExecutionRuntimeResolution | undefined,
  t: Translate = translate
): string | null {
  if (floorRuntime?.status !== 'repair-required') {
    return null
  }

  switch (floorRuntime.repair.reason) {
    case 'wsl-unavailable':
      return t(
        'auto.lib.projectSkillRuntime.wslUnavailable',
        'Floor runtime needs WSL before this skill can be installed.'
      )
    case 'wsl-distro-required':
      return t(
        'auto.lib.projectSkillRuntime.distroRequired',
        'Select a WSL distro for this floor before installing this skill.'
      )
    case 'wsl-distro-missing':
      return t(
        'auto.lib.projectSkillRuntime.distroMissing',
        'The selected WSL distro is unavailable. Choose an available distro or switch this floor to Windows.'
      )
  }
}

function getWslAgentSkillRuntime(
  distro: string | null,
  t: Translate = translate
): FloorAgentSkillRuntime {
  return {
    runtime: 'wsl',
    wslDistro: distro,
    label: distro ? `WSL ${distro}` : t('auto.lib.projectSkillRuntime.wslDefault', 'WSL default')
  }
}

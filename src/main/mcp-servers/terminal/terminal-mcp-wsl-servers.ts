// The host list's servers for an agent in a WSL distro. The guest can't reach Windows loopback, and
// its `orca` is a bridge to the Windows CLI, so a server that needs Orca goes through that CLI:
// - one through the relay (saved headers, Orca's sign-in, or a shared process) runs as
//   `orca mcp connect`, which bridges its stdio to the relay on Windows;
// - a command server with saved env runs in the guest, under a wrapper that reads the env from
//   `orca mcp env` over a pipe and execs the command, so no value sits on argv or in history.
import type { BotToolServer } from '../../../shared/bot-tools'
import { mcpEnvWrapperCommand } from '../../../shared/mcp-servers/mcp-env-pairs'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { isAbsolute, join } from 'node:path'
import { toWindowsWslPath } from '../../../shared/file-access/wsl-paths'
import { getManagedWslCliDir, getWslCliCommandName } from '../../cli/wsl/wsl-managed-cli'
import type { McpLaunchEntry } from '../mcp-host-list-launch'
import { resolveWslDefaultDistro } from '../../wsl/discovery/wsl-default-distro'
import { settleWslAutomountRoot } from '../../wsl/filesystem/wsl-automount-root'
import { wslGuestDrivePath } from './terminal-mcp-launch-files'
import { getCachedWslHome } from '../../wsl/discovery/wsl-home-cache'
import { MCP_CONFIG_AGENTS } from '../agent-configs/agent-mcp-config-locations'
import { readAgentMcpServerNames } from '../agent-configs/agent-mcp-config-read'
import { ORCA_CONTROL_NAME } from '../orca-control-server'

/** Each data folder's managed WSL launcher (a Windows path), resolved once per run: its files are
 *  named by their content, so they don't move while Orca runs. */
const launchers = new Map<string, string | null>()

function managedWslLauncher(): string | null {
  if (!hasAppEnvironment()) {
    return null
  }
  const app = getAppEnvironment()
  const userDataPath = app.getPath('userData')
  if (!launchers.has(userDataPath)) {
    const dir = getManagedWslCliDir({
      isPackaged: app.isPackaged(),
      userDataPath,
      ...(process.resourcesPath ? { resourcesPath: process.resourcesPath } : {})
    })
    launchers.set(userDataPath, dir ? join(dir, getWslCliCommandName(app.isPackaged())) : null)
  }
  return launchers.get(userDataPath) ?? null
}

/** Names the distro `distro` targets: `distro` itself, or WSL's default distro when null. */
export async function resolveWslDistroName(distro: string | null): Promise<string | null> {
  if (distro !== null) {
    return distro
  }
  const resolved = await resolveWslDefaultDistro().catch(() => null)
  return typeof resolved === 'string' && resolved.length > 0 ? resolved : null
}

/** Reads where `distro` mounts Windows drives when not yet read since it started; a failed read
 *  leaves the default (`/mnt/`), and the launch goes on. Returns the resolved distro name. */
export async function settleWslMountRoot(distro: string | null): Promise<string | null> {
  const resolved = await resolveWslDistroName(distro)
  if (resolved === null) {
    return null
  }
  await settleWslAutomountRoot(resolved)?.catch((error: unknown) => {
    console.warn(`[mcp-servers] ${String(error)}; guest paths assume /mnt/`)
  })
  return resolved
}

/** The guest path of this Orca's `orca` launcher for `distro`; null when it has none there. */
export function wslGuestOrcaLauncher(distro: string | null): string | null {
  const launcher = managedWslLauncher()
  return launcher ? wslGuestDrivePath(distro, launcher) : null
}

/** Check the guest's config without starting its distro just to inspect an optional server. */
export async function canOfferWslControl(
  agent: string,
  distro: string | null,
  cwd: string | undefined,
  env: NodeJS.ProcessEnv
): Promise<boolean> {
  const name = MCP_CONFIG_AGENTS.find((value) => value === agent)
  const resolved = await resolveWslDistroName(distro)
  const homeDir = resolved ? getCachedWslHome(resolved) : undefined
  if (!name || !resolved || !homeDir) {
    return false
  }
  const hostPath = (path: string): string | undefined =>
    path.startsWith('/')
      ? toWindowsWslPath(path, resolved)
      : path.startsWith('~/')
        ? join(homeDir, path.slice(2))
        : isAbsolute(path)
          ? path
          : undefined
  const guestEnv: NodeJS.ProcessEnv = {}
  for (const key of [
    'CODEX_HOME',
    'OPENCODE_CONFIG_DIR',
    'OPENCODE_CONFIG',
    'XDG_CONFIG_HOME',
    'COPILOT_HOME',
    'PI_CODING_AGENT_DIR'
  ]) {
    const value = env[key]
    if (value) {
      const mapped = hostPath(value)
      if (!mapped) {
        return false
      }
      guestEnv[key] = mapped
    }
  }
  const projectPath = cwd ? hostPath(cwd) : undefined
  if (cwd && !projectPath) {
    return false
  }
  const { names, folderDisabled } = await readAgentMcpServerNames(
    name,
    { homeDir, env: guestEnv, platform: 'win32', forLaunch: true },
    { projectPath }
  )
  return (
    !folderDisabled.has(ORCA_CONTROL_NAME) && !names.some(({ name }) => name === ORCA_CONTROL_NAME)
  )
}

export type WslServerLaunch = {
  agent: string
  workspaceId: string | null
  /** The guest launcher (`wslGuestOrcaLauncher`); null leaves out every server that needs Orca. */
  launcher: string | null
}

/** `orca mcp connect <id>` in the guest, naming the launch's workspace outright as the env wrapper
 *  does, so both resolve it the same way (mcp-caller-workspace.ts). */
export function wslConnectServer(
  entry: McpLaunchEntry,
  launch: WslServerLaunch
): BotToolServer | null {
  if (!entry.id || !launch.launcher) {
    return null
  }
  return {
    name: entry.server.name,
    command: launch.launcher,
    args: [
      'mcp',
      'connect',
      entry.id,
      '--agent',
      launch.agent,
      ...(launch.workspaceId ? ['--workspace', launch.workspaceId] : ['--outside-workspace'])
    ]
  }
}

/** What an agent that starts its servers with a trimmed environment must pass on for the guest's
 *  `orca` to reach Windows: the interop socket, and the distro its bridge names. */
export const WSL_INTEROP_ENV = ['WSL_INTEROP', 'WSL_DISTRO_NAME'] as const

/** The command server in the guest, its saved env read from this Orca by the wrapper. */
export function wslSavedEnvServer(
  entry: McpLaunchEntry,
  launch: WslServerLaunch
): BotToolServer | null {
  const { server } = entry
  if ('url' in server || !entry.id || !launch.launcher) {
    return null
  }
  return {
    name: server.name,
    ...mcpEnvWrapperCommand(
      {
        launcher: launch.launcher,
        id: entry.id,
        agent: launch.agent,
        workspaceId: launch.workspaceId
      },
      server
    )
  }
}

import { randomUUID } from 'node:crypto'
import { access, chmod, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ORCAD_CLI_ENTRY_FILENAME,
  ORCAD_WINDOWS_CLI_LAUNCHER_FILENAME
} from '../../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { nodeFileContentsEqual } from '../../../shared/file-content/node-file-content-equality'
import { buildUnixCliLauncher } from '../../cli/launchers/cli-dev-launcher'
import { renameFileWithWindowsRetryAsync } from '../../../shared/file-write/windows-retry-file-operations'
import { isBunAotExecutable } from '../../../shared/runtime/bun-compiled-executable'
import {
  isBunCompiledExecutable,
  resolveOrcadInstallRootAsync,
  resolveUserDataPath
} from '../host-runtime/orcad-app-paths'

// The native Windows launcher selects server mode when this sibling config exists.
export const ORCAD_WINDOWS_CLI_LAUNCHER_CONFIG_FILENAME = 'orca-launcher.cfg'
const RETIRED_LAUNCHER_SUFFIX = '.retired'

// Launchers are generated files. Stage beside the destination so a failed write never
// truncates a working executable, and Windows can retry the same atomic rename.
async function publishLauncherFile(
  target: string,
  contents: string | Uint8Array,
  options?: { mode: number }
): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: options?.mode ?? 0o600 })
    await renameFileWithWindowsRetryAsync(temporary, target)
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined)
  }
}

let launcherPath: string | null = null

export function getOrcadCliLauncherPath(): string | null {
  return launcherPath
}

export async function prepareOrcadCliLauncher(): Promise<void> {
  launcherPath = null
  const installRoot = await resolveOrcadInstallRootAsync()
  const entry = join(installRoot, ...ORCAD_CLI_ENTRY_FILENAME.split('/'))
  const aotRuntime = isBunAotExecutable()
  // Older slots and source-only runs may lack the CLI (AOT binaries compile the CLI internally).
  if (
    !aotRuntime &&
    !(await access(entry).then(
      () => true,
      () => false
    ))
  ) {
    return
  }
  const userDataPath = resolveUserDataPath()
  const binDir = join(userDataPath, 'cli', 'bin')
  if (process.platform === 'win32') {
    launcherPath = await prepareWindowsLauncher(installRoot, entry, userDataPath, binDir)
    return
  }
  const script = buildUnixCliLauncher(
    process.execPath,
    entry,
    userDataPath,
    aotRuntime ? 'bun-aot' : isBunCompiledExecutable() ? 'bun-compiled' : 'node'
  )
  await mkdir(binDir, { recursive: true })
  // Older clients type the Linux desktop `orca-ide claude-teams` into server terminals.
  const names = process.platform === 'linux' ? ['orca', 'orca-ide'] : ['orca']
  for (const name of names) {
    const path = join(binDir, name)
    const current = await readFile(path, 'utf8').catch(() => null)
    if (current !== script) {
      await publishLauncherFile(path, script, { mode: 0o700 })
    }
    await chmod(path, 0o700)
  }
  launcherPath = join(binDir, 'orca')
}

export function buildWindowsCliLauncherConfig(
  nodePath: string,
  cliEntryPath: string,
  userDataPath: string,
  runtimeKind: 'node' | 'bun-compiled' | 'bun-aot' = 'node'
): string {
  const runtimeLine =
    runtimeKind === 'bun-aot'
      ? 'runtime=bun-aot\n'
      : runtimeKind === 'bun-compiled'
        ? 'runtime=bun-compiled\n'
        : ''
  return `node=${nodePath}\ncli=${cliEntryPath}\nuser-data=${userDataPath}\n${runtimeLine}`
}

/** Native exe preserves arguments that cmd.exe reparses through batch %*. */
async function prepareWindowsLauncher(
  installRoot: string,
  entry: string,
  userDataPath: string,
  binDir: string
): Promise<string | null> {
  const source = join(installRoot, ...ORCAD_WINDOWS_CLI_LAUNCHER_FILENAME.split('/'))
  if (
    !(await access(source).then(
      () => true,
      () => false
    ))
  ) {
    return null
  }
  const path = join(binDir, 'orca.exe')
  await mkdir(binDir, { recursive: true })
  await removeRetiredLaunchers(binDir)
  const binary = await readFile(source)
  if (!(await nodeFileContentsEqual(path, binary).catch(() => false))) {
    try {
      await publishLauncherFile(path, binary)
    } catch {
      // Windows locks running images against overwrite but allows retirement by rename.
      await rename(path, `${path}.${randomUUID()}${RETIRED_LAUNCHER_SUFFIX}`)
      await publishLauncherFile(path, binary)
    }
  }
  const configPath = join(binDir, ORCAD_WINDOWS_CLI_LAUNCHER_CONFIG_FILENAME)
  const config = buildWindowsCliLauncherConfig(
    process.execPath,
    entry,
    userDataPath,
    isBunAotExecutable() ? 'bun-aot' : isBunCompiledExecutable() ? 'bun-compiled' : 'node'
  )
  if ((await readFile(configPath, 'utf8').catch(() => null)) !== config) {
    await publishLauncherFile(configPath, config)
  }
  return path
}

async function removeRetiredLaunchers(binDir: string): Promise<void> {
  const names = await readdir(binDir).catch(() => [])
  await Promise.all(
    names
      .filter((name) => name.startsWith('orca.exe.') && name.endsWith(RETIRED_LAUNCHER_SUFFIX))
      // Running retired images remain until a later cleanup.
      .map((name) => rm(join(binDir, name), { force: true }).catch(() => {}))
  )
}

import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { resolveGitBashPath } from '../../pty/shell-startup/git-bash'

const bash = process.platform === 'win32' ? (resolveGitBashPath() ?? '') : 'bash'
const resources = fileURLToPath(new URL('../../../../resources', import.meta.url))

it.skipIf(!bash).each([
  {
    platform: 'darwin',
    launcher: 'bin/orca',
    resourceDirectory: 'Orca Dev.app/Contents/Resources',
    executable: 'Orca Dev.app/Contents/MacOS/Orca'
  },
  {
    platform: 'linux',
    launcher: 'bin/orca-ide',
    resourceDirectory: 'Orca Dev/resources',
    executable: 'Orca Dev/orca-ide'
  }
])('resolves the $platform CLI inside a package in a path containing spaces', async (layout) => {
  const root = await mkdtemp(join(tmpdir(), 'Orca packaging fixtures '))
  try {
    const install = join(root, 'Archive.app staging')
    const packagedResources = join(install, layout.resourceDirectory)
    const launcher = join(packagedResources, layout.launcher)
    const entry = join(packagedResources, 'app.asar.unpacked', 'out', 'cli', 'index.js')
    const executable = join(install, layout.executable)
    await Promise.all(
      [launcher, entry, executable].map((file) => mkdir(dirname(file), { recursive: true }))
    )
    await Promise.all([
      copyFile(join(resources, layout.platform, layout.launcher), launcher),
      writeFile(entry, 'packaged CLI\n'),
      writeFile(
        executable,
        '#!/usr/bin/env bash\ncat "$1"\nshift\nprintf "%s\\n" "$ELECTRON_RUN_AS_NODE" "$@"\n',
        { mode: 0o755 }
      )
    ])
    let command = `./Archive.app staging/${layout.resourceDirectory}/${layout.launcher}`
    if (process.platform !== 'win32') {
      const registration = join(root, 'registered', 'bin')
      await mkdir(registration, { recursive: true })
      await symlink(relative(registration, launcher), join(registration, 'orca'))
      await symlink('registered/bin', join(root, 'bin'))
      command = './bin/orca'
    }
    const child = spawnSync(bash, [command, 'mcp', 'control'], {
      cwd: root,
      env: { ...process.env, ORCA_CLI_COMMAND: '', ORCA_CLI_HANDOFF: '' },
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true
    })
    expect(child.status, child.stderr || child.error?.message).toBe(0)
    expect(child.stdout.trim().split(/\r?\n/)).toEqual(['packaged CLI', '1', 'mcp', 'control'])
  } finally {
    await removeTree(root)
  }
})

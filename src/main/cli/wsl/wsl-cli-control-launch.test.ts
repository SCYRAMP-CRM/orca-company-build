import { spawnSync } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { resolveGitBashPath } from '../../pty/shell-startup/git-bash'
import { buildColocatedWslLauncher } from './wsl-cli-scripts'

const bash = process.platform === 'win32' ? (resolveGitBashPath() ?? '') : 'bash'

it.skipIf(!bash)(
  'forwards only Control caller variables from the managed WSL guest launcher',
  async () => {
    const folder = await mkdtemp(join(tmpdir(), 'orca WSL Control launch '))
    const launcher = join(folder, 'orca-ide')
    try {
      await writeFile(
        launcher,
        buildColocatedWslLauncher(
          'C:\\Orca\\resources\\bin\\orca.exe',
          'C:\\Windows\\powershell.exe'
        )
      )
      await writeFile(
        join(folder, 'wslpath'),
        '#!/usr/bin/env bash\nif [ "$1" = -u ]; then printf "%s/fake-interop\\n" "$PWD"; else printf "%s\\n" "$2"; fi\n',
        { mode: 0o755 }
      )
      await writeFile(
        join(folder, 'fake-interop'),
        '#!/usr/bin/env bash\nprintf "%s\\n" "$WSLENV" "${@: -2}"\n',
        { mode: 0o755 }
      )
      const run = (subcommand: string) => {
        const child = spawnSync(bash, [launcher, 'mcp', subcommand], {
          cwd: folder,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: [folder, process.env.PATH].join(delimiter),
            WSL_INTEROP: '/run/WSL/test_interop',
            WSLENV: 'ORCA_PAIRING_CODE:USER_SECRET',
            ORCA_PAIRING_CODE: 'not-for-the-local-control-server',
            ORCA_AGENT_SESSION_ID: 'chat-1'
          },
          timeout: 5_000,
          windowsHide: true
        })
        expect(child.status, child.stderr).toBe(0)
        return child.stdout.trim().split(/\r?\n/)
      }
      const [controlEnv, ...controlArgs] = run('control')
      expect(controlEnv.split(':')).toEqual([
        'ORCA_CONTROL_CALLER_FILE/w',
        'ORCA_CONTROL_EXPECTED_PRINCIPAL/w',
        'ORCA_STRUCTURED_SESSION/w',
        'ORCA_AGENT_SESSION_ID/w',
        'ORCA_TERMINAL_HANDLE/w',
        'ORCA_RUNTIME_SOURCE_ID/w',
        'ORCA_RUNTIME_SOURCE_INCARNATION/w',
        'ORCA_RUNTIME_SOURCE_PROFILE_PATH/w'
      ])
      expect(controlArgs).toEqual(['mcp', 'control'])
      expect(run('connect')).toEqual(['ORCA_PAIRING_CODE:USER_SECRET', 'mcp', 'connect'])
    } finally {
      await removeTree(folder)
    }
  }
)

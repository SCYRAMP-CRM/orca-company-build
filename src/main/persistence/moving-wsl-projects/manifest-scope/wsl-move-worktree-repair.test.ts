import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import type * as FsPromises from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toWindowsWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { Repo } from '../../../../shared/repository/repo-types'
import { collectWslMoveScope } from './wsl-move-scope'
import { findWindowsGitRefusals } from './wsl-move-windows-git-worktrees'
import { fixtureDistro, fixtureGit as git } from './wsl-move-git.test-fixture'
import { repairWslMoveWindowsGitWorktrees } from './wsl-move-worktree-repair'

const access = vi.hoisted((): { denied: string | null } => ({ denied: null }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  return {
    ...actual,
    stat: (...args: Parameters<typeof actual.stat>) =>
      args[0] === access.denied
        ? Promise.reject(Object.assign(new Error('Access denied'), { code: 'EACCES' }))
        : actual.stat(...args)
  }
})

const DISTRO = 'Ubuntu'

let host: ReturnType<typeof fixtureDistro>
const deps = (overrides: { running?: boolean } = {}) => ({
  isDistroRunning: vi.fn(async () => overrides.running ?? true),
  readablePath: vi.fn((linuxPath: string) => host.readablePath(linuxPath)),
  runHostGit: vi.fn(async (_distro: string, cwd: string, args: string[]) => {
    try {
      return { ok: true, stdout: host.hostGit(cwd, args) }
    } catch {
      return { ok: false, stdout: '' }
    }
  })
})

const repairCalls = (ports: ReturnType<typeof deps>) =>
  ports.runHostGit.mock.calls.filter(([, , args]) => args[1] === 'repair')

describe('repairWslMoveWindowsGitWorktrees', () => {
  let root: string
  let drive: { letter: string; share: string }
  let target: {
    repoPath: string
    distro: string
    mappedDrives: { letter: string; share: string }[]
  }
  const repo: Repo = {
    id: 'app',
    path: 'W:\\main',
    displayName: 'app',
    badgeColor: '#000',
    addedAt: 0
  }

  const initRepo = (name: string): void => {
    git(root, 'init', '-q', '-b', 'main', join(root, name))
    git(
      join(root, name),
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'init'
    )
  }

  /** What Git for Windows writes through `W:`: both links of a linked worktree as drive paths. */
  const linkAsWindowsGit = (name: string): void => {
    writeFileSync(join(root, name, '.git'), `gitdir: W:/main/.git/worktrees/${basename(name)}\n`)
    writeFileSync(join(root, 'main/.git/worktrees', basename(name), 'gitdir'), `W:/${name}/.git\n`)
  }

  const scope = async () =>
    collectWslMoveScope({ repos: [repo], folderWorkspaces: [], projectGroups: [] }, DISTRO, {
      mappedDrives: [drive],
      windowsGitRefusals: await findWindowsGitRefusals([repo], DISTRO, [drive], host.verdict)
    })

  /** The user removes the stale record themselves (`git worktree remove --force` on Windows). */
  const dropStaleRecord = (): void =>
    rmSync(join(root, 'main/.git/worktrees/gone'), { recursive: true })

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'wsl-worktree-repair-')))
    host = fixtureDistro(root)
    drive = { letter: 'W', share: toWindowsWslUncPath(host.linuxPath(), DISTRO) }
    target = { repoPath: repo.path, distro: DISTRO, mappedDrives: [drive] }
    initRepo('main')
  })

  function seedWorktrees(...extra: string[]): void {
    const names = ['wt', 'gone', ...extra]
    for (const name of names) {
      git(join(root, 'main'), 'worktree', 'add', '-q', join(root, name))
    }
    for (const name of names) {
      linkAsWindowsGit(name)
    }
    // A worktree deleted since: its record stays.
    rmSync(join(root, 'gone'), { recursive: true, force: true })
  }

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('changes nothing while a stale record remains, then repairs every link once it is gone', async () => {
    seedWorktrees()
    expect((await scope()).refused).toEqual([
      { kind: 'repo', id: 'app', reason: 'windows-git-worktrees' }
    ])
    const blocked = deps()
    expect(await repairWslMoveWindowsGitWorktrees(blocked, target)).toEqual({
      outcome: 'blocked',
      createdBy: 'git-for-windows',
      records: [{ path: 'W:/gone', reason: 'missing' }]
    })
    expect(blocked.runHostGit).not.toHaveBeenCalled()
    expect(readFileSync(join(root, 'wt/.git'), 'utf8')).toContain('W:/main')

    dropStaleRecord()
    const ports = deps()
    expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
      outcome: 'repaired',
      repaired: 1
    })
    expect(repairCalls(ports)).toEqual([
      [DISTRO, host.linuxPath('main'), ['worktree', 'repair', '--', host.linuxPath('wt')]]
    ])
    expect(readFileSync(join(root, 'main/.git/worktrees/wt/gitdir'), 'utf8').trim()).toBe(
      host.linuxPath('wt/.git')
    )
    expect(readFileSync(join(root, 'wt/.git'), 'utf8').trim()).toBe(
      `gitdir: ${host.linuxPath('main/.git/worktrees/wt')}`
    )
    expect(await scope()).toEqual({ repoIds: ['app'], folderWorkspaceIds: [], refused: [] })
  })

  it('never names a folder whose .git belongs to another repo’s worktree', async () => {
    seedWorktrees()
    dropStaleRecord()
    // Repo B now owns the folder this repo's record still names.
    initRepo('other')
    git(join(root, 'other'), 'worktree', 'add', '-q', join(root, 'taken'))
    const bLink = readFileSync(join(root, 'taken/.git'), 'utf8')
    mkdirSync(join(root, 'main/.git/worktrees/taken'))
    writeFileSync(join(root, 'main/.git/worktrees/taken/gitdir'), 'W:/taken/.git\n')
    const ports = deps()
    expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
      outcome: 'blocked',
      createdBy: 'git-for-windows',
      records: [{ path: 'W:/taken', reason: 'other-repo' }]
    })
    expect(ports.runHostGit).not.toHaveBeenCalled()
    expect(readFileSync(join(root, 'taken/.git'), 'utf8')).toBe(bLink)
  })

  it('calls a folder it can’t reach unreadable, never gone', async () => {
    seedWorktrees('locked/wt2')
    dropStaleRecord()
    // Windows and uid 0 cannot model a denied stat with POSIX mode bits.
    const useMode = process.platform !== 'win32' && process.getuid?.() !== 0
    if (useMode) {
      chmodSync(join(root, 'locked'), 0)
    } else {
      access.denied = join(root, 'locked/wt2')
    }
    try {
      const ports = deps()
      expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
        outcome: 'blocked',
        createdBy: 'git-for-windows',
        records: [{ path: 'W:/locked/wt2', reason: 'unreadable' }]
      })
      expect(ports.runHostGit).not.toHaveBeenCalled()
    } finally {
      access.denied = null
      if (useMode) {
        chmodSync(join(root, 'locked'), 0o755)
      }
    }
  })

  it('is idempotent: a second Repair finds nothing to fix and runs no Git', async () => {
    seedWorktrees()
    dropStaleRecord()
    await repairWslMoveWindowsGitWorktrees(deps(), target)
    const again = deps()
    expect(await repairWslMoveWindowsGitWorktrees(again, target)).toEqual({
      outcome: 'repaired',
      repaired: 0
    })
    expect(again.runHostGit).not.toHaveBeenCalled()
  })

  it('never reads or runs Git in a stopped distro', async () => {
    seedWorktrees()
    const ports = deps({ running: false })
    expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
      outcome: 'distro-stopped',
      distro: DISTRO
    })
    expect(ports.readablePath).not.toHaveBeenCalled()
    expect(ports.runHostGit).not.toHaveBeenCalled()
  })

  it('checks the distro again right before Git, and runs none once it stopped', async () => {
    seedWorktrees()
    dropStaleRecord()
    const ports = deps()
    ports.isDistroRunning.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
      outcome: 'distro-stopped',
      distro: DISTRO
    })
    expect(ports.runHostGit).not.toHaveBeenCalled()
  })

  it('asks for a newer Git when the distro has one older than 2.31, before repairing', async () => {
    seedWorktrees()
    dropStaleRecord()
    const ports = deps()
    ports.runHostGit.mockResolvedValue({ ok: true, stdout: 'git version 2.25.1\n' })
    expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
      outcome: 'git-too-old',
      distro: DISTRO,
      version: '2.25.1'
    })
    expect(repairCalls(ports)).toEqual([])
    expect(readFileSync(join(root, 'wt/.git'), 'utf8')).toContain('W:/')
  })

  it('reports a failure when Git leaves the links as they were', async () => {
    seedWorktrees()
    dropStaleRecord()
    const ports = deps()
    ports.runHostGit.mockResolvedValue({ ok: true, stdout: 'git version 2.43.0' })
    expect(await repairWslMoveWindowsGitWorktrees(ports, target)).toEqual({
      outcome: 'failed',
      detail: 'links-unchanged'
    })
  })
})

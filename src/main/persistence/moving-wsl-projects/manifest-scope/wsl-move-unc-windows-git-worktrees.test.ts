// A repo added by its share path (`\\wsl.localhost\…`, the usual way) whose worktrees Git for
// Windows made has `//wsl.localhost/…` links the host's Git can't follow. The move must refuse it
// until Repair, and must not read the share while the distro is stopped.
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toWindowsWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { Repo } from '../../../../shared/repository/repo-types'
import { readWslMoveSourceDrives } from '../execution/wsl-move-driver-source-drives'
import { collectWslMoveScope } from './wsl-move-scope'
import { fixtureDistro, fixtureGit } from './wsl-move-git.test-fixture'
import { repairWslMoveWindowsGitWorktrees } from './wsl-move-worktree-repair'

const DISTRO = 'Ubuntu'

describe('a share-path repo with Git-for-Windows worktrees', () => {
  let root: string
  let repo: Repo
  let host: ReturnType<typeof fixtureDistro>
  const unc = (linuxPath: string): string => `//wsl.localhost/${DISTRO}${linuxPath}`
  // This process reads the fixture's "distro" directly; the verdict gets the share path.
  const verdict = vi.fn((share: string, distro: string) => host.verdict(share, distro))

  const scopeWith = async (running: boolean) => {
    const catalog = { repos: [repo], folderWorkspaces: [], projectGroups: [] }
    const drives = await readWslMoveSourceDrives(
      { windowsGitVerdict: verdict, isDistroRunning: async () => running },
      catalog,
      { distro: DISTRO }
    )
    return collectWslMoveScope(catalog, DISTRO, drives)
  }

  beforeEach(() => {
    verdict.mockClear()
    root = realpathSync(mkdtempSync(join(tmpdir(), 'wsl-unc-worktrees-')))
    host = fixtureDistro(root)
    const main = join(root, 'main')
    fixtureGit(root, 'init', '-q', '-b', 'main', main)
    fixtureGit(
      main,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'i'
    )
    fixtureGit(main, 'worktree', 'add', '-q', join(root, 'wt'))
    // What Git for Windows writes for a repo opened at `\\wsl.localhost\Ubuntu\…`.
    writeFileSync(
      join(root, 'wt/.git'),
      `gitdir: ${unc(host.linuxPath('main/.git/worktrees/wt'))}\n`
    )
    writeFileSync(join(main, '.git/worktrees/wt/gitdir'), `${unc(host.linuxPath('wt/.git'))}\n`)
    repo = {
      id: 'app',
      path: toWindowsWslUncPath(host.linuxPath('main'), DISTRO),
      displayName: 'app',
      badgeColor: '#000',
      addedAt: 0
    }
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('is refused until Repair, then moves', async () => {
    expect((await scopeWith(true)).refused).toEqual([
      { kind: 'repo', id: 'app', reason: 'windows-git-worktrees' }
    ])
    const result = await repairWslMoveWindowsGitWorktrees(
      {
        isDistroRunning: async () => true,
        readablePath: host.readablePath,
        runHostGit: async (_distro, cwd, args) => ({ ok: true, stdout: host.hostGit(cwd, args) })
      },
      { repoPath: repo.path, distro: DISTRO, mappedDrives: [] }
    )
    expect(result).toEqual({ outcome: 'repaired', repaired: 1 })
    expect(readFileSync(join(root, 'wt/.git'), 'utf8').trim()).toBe(
      `gitdir: ${host.linuxPath('main/.git/worktrees/wt')}`
    )
    expect(await scopeWith(true)).toEqual({ repoIds: ['app'], folderWorkspaceIds: [], refused: [] })
  })

  it('reads nothing through the share of a stopped distro, and keeps the repo here', async () => {
    expect((await scopeWith(false)).refused).toEqual([
      { kind: 'repo', id: 'app', reason: 'git-unreadable' }
    ])
    expect(verdict).not.toHaveBeenCalled()
  })
})

import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertCompanionMembersCleanForRemoval,
  cleanupCompanionMembersForWorktree
} from './project-worktree-companion-cleanup'
import { materializePlainFolderTaskFolder } from './plain-folder-task-folder'

const tempDirs: string[] = []

async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

// Windows can allow directory junctions while denying file symlinks. Check the
// filesystem independently so a materialization failure cannot decide the expectation.
async function canLinkFile(source: string, probe: string): Promise<boolean> {
  if (process.platform !== 'win32') {
    return true
  }
  try {
    await fs.symlink(source, probe, 'file')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'EPERM') {
      return false
    }
    throw error
  }
  await fs.unlink(probe)
  return true
}

function initGitRepo(repoPath: string): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoPath, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.email', 'test@orca.local'], {
    cwd: repoPath,
    stdio: 'ignore'
  })
  execFileSync('git', ['config', 'user.name', 'Orca Test'], { cwd: repoPath, stdio: 'ignore' })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: repoPath, stdio: 'ignore' })
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
})

describe('plain-folder multi-repo TaskFolder lifecycle', () => {
  it('materializes aligned worktrees + loose root symlinks and tears down safely without harming parent files', async () => {
    const parentRoot = await createTempDir('orca-plain-parent-')
    const taskRoot = path.join(await createTempDir('orca-plain-task-'), 'feat-billing')
    const apiPath = path.join(parentRoot, 'api')
    const webPath = path.join(parentRoot, 'web')
    await fs.mkdir(apiPath, { recursive: true })
    await fs.mkdir(webPath, { recursive: true })
    initGitRepo(apiPath)
    initGitRepo(webPath)
    const composePath = path.join(parentRoot, 'docker-compose.yml')
    await fs.writeFile(composePath, 'version: "3.9"\n', 'utf8')
    const fileLinks = await canLinkFile(composePath, path.join(path.dirname(taskRoot), 'probe'))
    const config = path.join(parentRoot, 'config')
    await fs.mkdir(config)
    await fs.writeFile(path.join(config, 'settings.txt'), 'keep me\n', 'utf8')

    const materialized = await materializePlainFolderTaskFolder({
      plan: {
        projectId: 'proj-acme',
        anchor: {
          memberId: 'member-anchor',
          displayName: 'acme-platform',
          kind: 'folder',
          sourcePath: parentRoot,
          segment: 'acme-platform'
        },
        companions: [
          {
            memberId: 'member-api',
            displayName: 'api',
            kind: 'git',
            sourcePath: apiPath,
            segment: 'api'
          },
          {
            memberId: 'member-web',
            displayName: 'web',
            kind: 'git',
            sourcePath: webPath,
            segment: 'web'
          }
        ]
      },
      taskRootPath: taskRoot,
      branchName: 'feat/billing'
    })

    expect(materialized.members).toHaveLength(2)
    expect([...materialized.linkedRootEntries].sort()).toEqual(
      fileLinks ? ['config', 'docker-compose.yml'] : ['config']
    )

    const apiCheckout = path.join(taskRoot, 'api')
    const webCheckout = path.join(taskRoot, 'web')
    const apiBranch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: apiCheckout,
      encoding: 'utf8'
    }).trim()
    const webBranch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: webCheckout,
      encoding: 'utf8'
    }).trim()
    expect(apiBranch).toBe('feat/billing')
    expect(webBranch).toBe('feat/billing')

    const linkedConfig = path.join(taskRoot, 'config')
    expect((await fs.lstat(linkedConfig)).isSymbolicLink()).toBe(true)
    expect(await fs.realpath(linkedConfig)).toBe(await fs.realpath(config))
    const linkedCompose = path.join(taskRoot, 'docker-compose.yml')
    if (fileLinks) {
      const linkedComposeStat = await fs.lstat(linkedCompose)
      expect(linkedComposeStat.isSymbolicLink()).toBe(true)
      expect(await fs.realpath(linkedCompose)).toBe(await fs.realpath(composePath))
    } else {
      await expect(fs.lstat(linkedCompose)).rejects.toMatchObject({ code: 'ENOENT' })
    }

    // Dirty check blocks removal when a Git member has uncommitted changes.
    await fs.writeFile(path.join(apiCheckout, 'dirty.txt'), 'uncommitted\n', 'utf8')
    await expect(
      assertCompanionMembersCleanForRemoval({
        members: materialized.members,
        anchorCheckoutPath: ''
      })
    ).rejects.toThrow(/uncommitted changes/i)

    await fs.rm(path.join(apiCheckout, 'dirty.txt'))
    await assertCompanionMembersCleanForRemoval({
      members: materialized.members,
      anchorCheckoutPath: ''
    })

    // Cleanup removes worktrees, unlinks loose root symlinks, and preserves parent-folder files.
    await cleanupCompanionMembersForWorktree({
      taskFolderRoot: taskRoot,
      members: materialized.members,
      anchorCheckoutPath: '',
      deleteBranch: true
    })

    await expect(fs.lstat(taskRoot)).rejects.toThrow()
    const parentCompose = await fs.readFile(composePath, 'utf8')
    expect(parentCompose).toBe('version: "3.9"\n')
    expect(await fs.readFile(path.join(config, 'settings.txt'), 'utf8')).toBe('keep me\n')
  })

  it('preserves a companion branch pushed to its own upstream when not merged into base', async () => {
    const parentRoot = await createTempDir('orca-plain-parent-upstream-')
    const originPath = path.join(await createTempDir('orca-plain-origin-'), 'api.git')
    const taskRoot = path.join(await createTempDir('orca-plain-task-upstream-'), 'feat-unmerged')
    const apiPath = path.join(parentRoot, 'api')
    await fs.mkdir(apiPath, { recursive: true })
    initGitRepo(apiPath)
    execFileSync('git', ['init', '-q', '--bare', originPath], { stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', originPath], { cwd: apiPath, stdio: 'ignore' })
    execFileSync('git', ['push', '-q', '-u', 'origin', 'main'], { cwd: apiPath, stdio: 'ignore' })
    execFileSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], {
      cwd: apiPath,
      stdio: 'ignore'
    })

    const materialized = await materializePlainFolderTaskFolder({
      plan: {
        projectId: 'proj-acme',
        anchor: {
          memberId: 'member-anchor',
          displayName: 'acme-platform',
          kind: 'folder',
          sourcePath: parentRoot,
          segment: 'acme-platform'
        },
        companions: [
          {
            memberId: 'member-api',
            displayName: 'api',
            kind: 'git',
            sourcePath: apiPath,
            segment: 'api'
          }
        ]
      },
      taskRootPath: taskRoot,
      branchName: 'feat/unmerged-companion'
    })

    const apiCheckout = path.join(taskRoot, 'api')
    await fs.writeFile(path.join(apiCheckout, 'work.txt'), 'unmerged\n', 'utf8')
    execFileSync('git', ['add', 'work.txt'], { cwd: apiCheckout, stdio: 'ignore' })
    execFileSync('git', ['commit', '-qm', 'unmerged work'], { cwd: apiCheckout, stdio: 'ignore' })
    execFileSync('git', ['push', '-q', '-u', 'origin', 'feat/unmerged-companion'], {
      cwd: apiCheckout,
      stdio: 'ignore'
    })
    const expectedHead = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: apiCheckout,
      encoding: 'utf8'
    }).trim()

    await cleanupCompanionMembersForWorktree({
      taskFolderRoot: taskRoot,
      members: materialized.members,
      anchorCheckoutPath: '',
      deleteBranch: true
    })

    const remainingHead = execFileSync('git', ['rev-parse', 'refs/heads/feat/unmerged-companion'], {
      cwd: apiPath,
      encoding: 'utf8'
    }).trim()
    expect(remainingHead).toBe(expectedHead)
  })
})

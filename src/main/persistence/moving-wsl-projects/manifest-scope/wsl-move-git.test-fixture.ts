import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, posix, sep } from 'node:path'
import { wslUncPathToLinux } from '../../../../shared/file-access/wsl-paths'
import { windowsGitWorktreeVerdict } from './wsl-move-windows-git-worktrees'

/** The tests edit the .git pointer files. Windows won't open a hidden file with O_CREAT. */
export function fixtureGit(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'core.hideDotFiles=false', ...args], {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

export function fixtureDistro(root: string) {
  const windows = process.platform === 'win32'
  const linuxRoot = windows ? posix.join('/home', basename(root)) : root
  const linuxPath = (...parts: string[]) => posix.join(linuxRoot, ...parts)
  const readablePath = (path: string) => {
    const tail = posix.relative(linuxRoot, path)
    if (
      !posix.isAbsolute(path) ||
      tail.split('/').includes('..') ||
      (windows && /[:\\]/.test(tail))
    ) {
      throw new Error('Expected a path inside the fixture distro')
    }
    return join(root, tail)
  }
  const verdict = (share: string, distro: string) => {
    const linux = wslUncPathToLinux(share, distro)
    if (!linux) {
      throw new Error('Expected the fixture distro share')
    }
    return windowsGitWorktreeVerdict(readablePath(linux), distro)
  }

  function hostGit(cwd: string, args: string[]): string {
    const native = readablePath(cwd)
    if (!windows || args[0] !== 'worktree' || args[1] !== 'repair') {
      return fixtureGit(native, ...args)
    }
    const folders = args.slice(3).map(readablePath)
    const links = folders.flatMap((folder) => {
      const admin = join(native, '.git', 'worktrees', basename(folder))
      return [join(folder, '.git'), join(admin, 'gitdir')]
    })
    const hostRoot = root.split(sep).join('/')
    // Keep real Git for Windows away from live shares and mapped drives. Both links remain broken.
    for (const file of links) {
      const original = readFileSync(file, 'utf8')
      const disconnected = original
        .replace(`//wsl.localhost/Ubuntu${linuxRoot}/`, 'W:/')
        .replace('W:/', `${hostRoot}/disconnected/`)
      if (disconnected === original) {
        throw new Error('Expected a broken Windows worktree link')
      }
      writeFileSync(file, disconnected)
    }
    const stdout = fixtureGit(native, ...args.slice(0, 3), ...folders)
    // Only project the root spelling after Git itself has restored both ends of each worktree.
    for (const folder of folders) {
      if (
        fixtureGit(folder, 'rev-parse', '--show-toplevel').trim() !== folder.split(sep).join('/')
      ) {
        throw new Error('Repair did not recover the original checkout')
      }
    }
    for (const file of links) {
      const repaired = readFileSync(file, 'utf8')
      if (!repaired.includes(`${hostRoot}/`) || repaired.includes(`${hostRoot}/disconnected/`)) {
        throw new Error('Git left a broken link')
      }
      writeFileSync(file, repaired.replace(hostRoot, linuxRoot))
    }
    return stdout
  }
  return { linuxPath, readablePath, verdict, hostGit }
}

import { link, mkdir, mkdtemp, realpath, rmdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readScopedControlFile } from './scoped-files'

it('reads only bounded regular workspace files and rejects traversal, linked directory escapes and hard links', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'orca-control-files-test-')))
  const workspace = join(base, 'workspace')
  const other = join(base, 'other')
  const escape = join(workspace, 'outside')
  const duplicate = join(workspace, 'linked.txt')
  const secret = join(other, 'private.txt')
  const local = join(workspace, 'allowed.txt')
  try {
    await mkdir(workspace)
    await mkdir(other)
    await writeFile(local, 'hello')
    await writeFile(secret, 'private')
    await symlink(other, escape, process.platform === 'win32' ? 'junction' : 'dir')
    await link(secret, duplicate)

    expect((await readScopedControlFile(workspace, 'allowed.txt', 100)).toString()).toBe('hello')
    await expect(readScopedControlFile(workspace, 'allowed.txt', 2)).rejects.toThrow(
      'File too large'
    )
    await expect(
      readScopedControlFile(workspace, join('..', 'other', 'private.txt'), 100)
    ).rejects.toThrow('calling session')
    await expect(
      readScopedControlFile(workspace, join('outside', 'private.txt'), 100)
    ).rejects.toThrow('calling session')
    await expect(readScopedControlFile(workspace, 'linked.txt', 100)).rejects.toThrow(
      'calling session'
    )
  } finally {
    for (const file of [escape, duplicate, secret, local]) {
      await unlink(file).catch(() => {})
    }
    for (const folder of [workspace, other, base]) {
      await rmdir(folder)
    }
  }
})

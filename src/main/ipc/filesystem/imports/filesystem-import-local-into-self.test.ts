import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { importOneSource } from './filesystem-import-local'

let root = ''
let floor = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-import-nesting-'))
  floor = join(root, 'project')
  await mkdir(join(floor, 'sub'), { recursive: true })
  await writeFile(join(floor, 'readme.md'), 'hello')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('importOneSource into the dropped folder', () => {
  it.each([
    ['its own subfolder', () => join(floor, 'sub')],
    ['itself', () => floor]
  ])('refuses a folder dropped onto %s', async (_label, destDir) => {
    const before = await readdir(destDir())

    const result = await importOneSource(floor, destDir(), new Set())

    expect(result).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('subdirectory of self')
    })
    expect(await readdir(destDir())).toEqual(before)
  })

  it('refuses a destination reached through a link to the dropped folder', async () => {
    const link = join(root, 'link')
    await symlink(floor, link, process.platform === 'win32' ? 'junction' : 'dir')

    const result = await importOneSource(floor, join(link, 'sub'), new Set())

    expect(result).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('subdirectory of self')
    })
    expect(await readdir(join(floor, 'sub'))).toEqual([])
  })

  it('still imports a folder dropped onto its parent as a renamed copy', async () => {
    const result = await importOneSource(floor, root, new Set())

    expect(result).toMatchObject({
      status: 'imported',
      destPath: join(root, 'project copy'),
      renamed: true
    })
    expect((await readdir(join(root, 'project copy'))).sort()).toEqual(['readme.md', 'sub'])
  })
})

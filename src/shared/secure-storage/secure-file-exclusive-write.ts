import { constants } from 'node:fs'
import { lstat, mkdir, open, type FileHandle } from 'node:fs/promises'
import { dirname } from 'node:path'
import { removeFileWithWindowsRetryAsync } from '../file-write/windows-retry-file-operations'
import { hardenWindowsCredentialPath } from './windows-credential-file-io'

async function verifyOwnerMode(file: FileHandle, mode: number): Promise<boolean> {
  const owner = process.getuid?.()
  const stats = await file.stat()
  if (stats.uid !== owner) {
    return false
  }
  if ((stats.mode & 0o7777) !== mode) {
    await file.chmod(mode)
    return ((await file.stat()).mode & 0o7777) === mode
  }
  return true
}

async function protectDirectory(path: string): Promise<boolean> {
  await mkdir(path, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') {
    return (await lstat(path)).isDirectory() && (await hardenWindowsCredentialPath(path, true))
  }
  const dir = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    return await verifyOwnerMode(dir, 0o700)
  } finally {
    await dir.close()
  }
}

/** Use a fresh opaque path and write through the same handle only after verifying its protection. */
export async function writeNewOwnerOnlyFile(
  path: string,
  contents: string,
  isCurrent: () => boolean
): Promise<boolean> {
  if (!(await protectDirectory(dirname(path))) || !isCurrent()) {
    return false
  }
  const file = await open(path, 'wx', 0o600)
  let published = false
  try {
    let written = false
    try {
      const restricted =
        process.platform === 'win32'
          ? await hardenWindowsCredentialPath(path, false)
          : await verifyOwnerMode(file, 0o600)
      if (restricted && isCurrent()) {
        await file.writeFile(contents, 'utf8')
        written = true
      }
    } finally {
      await file.close()
    }
    published = written && isCurrent()
    return published
  } finally {
    if (!published) {
      await removeFileWithWindowsRetryAsync(path)
    }
  }
}

import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { readPrivateWindowsFile } from '../../../secure-storage/secure-path-windows-acl'

export const ORCA_CONTROL_CALLER_FILE_ENV = 'ORCA_CONTROL_CALLER_FILE'
export const ORCA_CONTROL_CALLER_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const TOKEN_BYTES = 43
const CARRIER_NAME = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

export function orcaControlCallerFilePath(profile: string, name: string): string | null {
  return isAbsolute(profile) && CARRIER_NAME.test(name)
    ? join(profile, 'orca-control-callers', name)
    : null
}

async function readPrivatePosixFile(path: string): Promise<Buffer | null> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stats = await file.stat()
    if (
      !stats.isFile() ||
      stats.uid !== process.getuid?.() ||
      (stats.mode & 0o077) !== 0 ||
      stats.size !== TOKEN_BYTES
    ) {
      return null
    }
    const bytes = Buffer.alloc(TOKEN_BYTES + 1)
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
    return bytesRead === TOKEN_BYTES ? bytes.subarray(0, bytesRead) : null
  } finally {
    await file.close()
  }
}

export async function readOrcaControlCallerFile(
  env: Readonly<NodeJS.ProcessEnv>
): Promise<string | null> {
  const path = orcaControlCallerFilePath(
    env.ORCA_USER_DATA_PATH ?? '',
    env[ORCA_CONTROL_CALLER_FILE_ENV] ?? ''
  )
  if (!path) {
    return null
  }
  try {
    const bytes =
      process.platform === 'win32'
        ? readPrivateWindowsFile(path, TOKEN_BYTES)
        : await readPrivatePosixFile(path)
    const token = bytes?.toString('utf8')
    return token && ORCA_CONTROL_CALLER_TOKEN_PATTERN.test(token) ? token : null
  } catch {
    return null
  }
}

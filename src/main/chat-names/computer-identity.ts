import { randomUUID } from 'node:crypto'
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'

/** One lasting id per Orca data folder, shared with the usage page: whichever feature runs first
 *  writes `orca-computer.json`, and neither rewrites it. */
export const COMPUTER_IDENTITY_FILE = 'orca-computer.json'

const DEVICE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{3,99}$/

function missing(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}
function decode(text: string): string {
  const data: unknown = JSON.parse(text)
  if (
    !data ||
    typeof data !== 'object' ||
    !('deviceId' in data) ||
    typeof data.deviceId !== 'string' ||
    !DEVICE_ID.test(data.deviceId)
  ) {
    throw new Error(`${COMPUTER_IDENTITY_FILE} has no usable deviceId`)
  }
  return data.deviceId
}

/** Publish a complete identity atomically. Never replace an identity already used by another process. */
export async function readOrCreateComputerId(userDataPath: string): Promise<string> {
  const path = join(userDataPath, COMPUTER_IDENTITY_FILE)
  try {
    return decode(await readFile(path, 'utf8'))
  } catch (error) {
    if (!missing(error, 'ENOENT')) {
      throw error
    }
  }
  await mkdir(userDataPath, { recursive: true })
  const deviceId = randomUUID()
  const staging = `${path}.${deviceId}.tmp`
  await writeFile(staging, `${JSON.stringify({ deviceId })}\n`, { mode: 0o600, flag: 'wx' })
  try {
    await link(staging, path)
    return deviceId
  } catch (error) {
    if (!missing(error, 'EEXIST')) {
      throw error
    }
    return decode(await readFile(path, 'utf8'))
  } finally {
    await unlink(staging)
  }
}

/** The name this computer is listed under in the CRM and shown next to each of its threads: the
 *  computer's own name, or the owner's `ORCA_COMPUTER_NAME` when set (for example "Laptop"). */
export function computerName(env: NodeJS.ProcessEnv = process.env): string {
  return env.ORCA_COMPUTER_NAME?.trim().slice(0, 80) || hostname() || 'Unnamed computer'
}

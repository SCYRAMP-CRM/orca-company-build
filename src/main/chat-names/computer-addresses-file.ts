import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChatNamesWrite } from './chat-names-state-file'
import { normalizeComputerAddress } from '../../shared/chat-names/computer-address'

const addressesPath = (userDataPath: string): string =>
  join(userDataPath, 'orca-chat-names-addresses.json')

/** Where each other computer's Orca can be opened, by that computer's id. Kept apart from the
 *  CRM copy, which a new connection replaces. Never sent to the CRM. */
export async function readComputerAddresses(userDataPath: string): Promise<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(addressesPath(userDataPath), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) {
      return {}
    }
    const result: Record<string, string> = {}
    for (const [deviceId, value] of Object.entries(parsed)) {
      const address = typeof value === 'string' ? normalizeComputerAddress(value) : null
      if (address) {
        result[deviceId] = address
      }
    }
    return result
  } catch {
    return {}
  }
}

/** Saves one computer's address; `null` removes it. Returns false for an address that is not a web address. */
export async function writeComputerAddress(
  persist: ChatNamesWrite,
  userDataPath: string,
  deviceId: string,
  address: string | null
): Promise<boolean> {
  const next = { ...(await readComputerAddresses(userDataPath)) }
  if (address === null) {
    delete next[deviceId]
  } else {
    const normalized = normalizeComputerAddress(address)
    if (!normalized) {
      return false
    }
    next[deviceId] = normalized
  }
  await persist(userDataPath, 'addresses', next)
  return true
}

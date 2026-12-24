// Trusted local provisioning of paired devices for Agents, with no page for it yet: the host's owner lists them in
// `<profile>/agents/device-bindings.json` (a folder only someone with this PC's profile can write).
//   { "devices": [ { "deviceId": "<id shown to the device>", "userId": "u-ravi", "displayName": "Ravi", "role": "member" } ],
//     "revoked": [ "<deviceId>" ], "trusted": [ "<deviceId of an existing full-access device>" ] }
// `trusted` lists the paired devices that keep full host rights. Once this file exists, every other paired device is
// restricted (members, revoked and unlisted devices alike); a revoked device never goes back to full rights.
// The file is the only way the first owner comes to exist; nobody becomes the owner by being first. What a valid file
// says is copied into the database, which is what counts afterwards: losing or damaging the file never loosens anything.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isAgentRecord } from './agents-values'

export type AgentDeviceBinding = {
  deviceId: string
  userId: string
  displayName: string
  role?: 'member' | 'owner'
}

export type Parsed = {
  exists: boolean
  devices: AgentDeviceBinding[]
  revoked: Set<string>
  trusted: Set<string>
}

let cached: { path: string; mtimeMs: number; size: number; value: Parsed } | null = null

function parse(raw: string): Parsed {
  const out: Parsed = { exists: true, devices: [], revoked: new Set(), trusted: new Set() }
  const doc: unknown = JSON.parse(raw)
  if (!isAgentRecord(doc)) {
    throw new Error('Invalid device bindings.')
  }
  if (Array.isArray(doc.devices)) {
    for (const entry of doc.devices) {
      if (
        isAgentRecord(entry) &&
        typeof entry.deviceId === 'string' &&
        entry.deviceId.trim() &&
        typeof entry.userId === 'string' &&
        entry.userId.trim() &&
        typeof entry.displayName === 'string' &&
        entry.displayName.trim()
      ) {
        out.devices.push({
          deviceId: entry.deviceId.trim(),
          userId: entry.userId.trim(),
          displayName: entry.displayName.trim(),
          ...(entry.role === 'owner' ? { role: 'owner' as const } : {})
        })
      }
    }
  }
  if (Array.isArray(doc.revoked)) {
    for (const id of doc.revoked) {
      if (typeof id === 'string' && id.trim()) {
        out.revoked.add(id.trim())
      }
    }
  }
  if (Array.isArray(doc.trusted)) {
    for (const id of doc.trusted) {
      if (typeof id === 'string' && id.trim()) {
        out.trusted.add(id.trim())
      }
    }
  }
  return out
}

export type BindingsFileState =
  | { state: 'missing' }
  | { state: 'malformed' }
  | { state: 'ok'; value: Parsed }

/** The file is read again only when it changed. A missing or damaged file says nothing: the database keeps what was provisioned. */
export function readBindingsFile(userData: string): BindingsFileState {
  const path = join(userData, 'agents', 'device-bindings.json')
  try {
    const stat = statSync(path)
    if (cached?.path === path && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return { state: 'ok', value: cached.value }
    }
    const value = parse(readFileSync(path, 'utf8'))
    cached = { path, mtimeMs: stat.mtimeMs, size: stat.size, value }
    return { state: 'ok', value }
  } catch (error) {
    cached = null
    return error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'
      ? { state: 'missing' }
      : { state: 'malformed' }
  }
}

export function bindingForDevice(userData: string, deviceId: string): AgentDeviceBinding | null {
  const file = readBindingsFile(userData)
  if (file.state !== 'ok' || file.value.revoked.has(deviceId)) {
    return null
  }
  return file.value.devices.find((entry) => entry.deviceId === deviceId) ?? null
}

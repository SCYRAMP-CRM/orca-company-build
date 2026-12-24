import { z } from 'zod'

// The CRM's per-person device list (item 93), reached through the Orca Dev CRM sign-in front: it keeps the
// CRM token on the server and passes only the routes listed in
// `config/scripts/browser-crm-gate/sam-crm-api.mjs`. Nothing here reads, stores or logs a token, and nothing
// here repeats on a timer: each call is one answer to one press or one page open.

export const DEVICES_API = '/sam-crm/api/org/orca/devices'
const CSRF_API = '/sam-crm/api/auth/csrf-token'
const NAME_LIMIT = 200

export type CrmDevice = {
  id: string
  deviceId: string
  name: string
  platform: string | null
  /** ISO time the person first added it; empty when the CRM did not say. */
  addedAt: string
  /** How many chat names the CRM holds for it (Step 5); null when that table is not there. */
  chatCount: number | null
  /** The signed-in person owns this row. */
  mine: boolean
}

export type DeviceGroup = {
  userId: string
  name: string
  email: string | null
  devices: CrmDevice[]
}
/** `all`: an organisation admin sees everybody's devices; `own`: everybody else sees only their own. */
export type DevicesByUser = { scope: 'all' | 'own'; users: DeviceGroup[] }

export type DevicesFailureKind = 'signed-out' | 'unavailable' | 'failed'

export class DevicesError extends Error {
  readonly kind: DevicesFailureKind
  constructor(kind: DevicesFailureKind, message: string) {
    super(message)
    this.name = 'DevicesError'
    this.kind = kind
  }
}

const Device = z.object({
  id: z.string().min(1),
  deviceId: z.string().min(1),
  name: z.string().nullish(),
  platform: z.string().nullish(),
  addedAt: z.string().nullish(),
  chatCount: z.number().nullish(),
  mine: z.boolean().nullish()
})
const DeviceList = z.object({ devices: z.array(Device) })
const Registered = z.object({ device: Device, created: z.boolean() })
const Renamed = z.object({ device: Device })
const ByUser = z.object({
  scope: z.enum(['all', 'own']),
  users: z.array(
    z.object({
      userId: z.string().min(1),
      name: z.string().nullish(),
      email: z.string().nullish(),
      devices: z.array(Device)
    })
  )
})
const Csrf = z.object({ csrfToken: z.string().min(1) })

function toDevice(row: z.infer<typeof Device>): CrmDevice {
  return {
    id: row.id,
    deviceId: row.deviceId,
    name: row.name ?? '',
    platform: row.platform ?? null,
    addedAt: row.addedAt ?? '',
    chatCount: row.chatCount ?? null,
    mine: row.mine ?? false
  }
}

/** One line, at most 200 characters, as the CRM stores it; blank is refused here, not guessed. */
export function cleanDeviceName(raw: string): string {
  let line = ''
  let inControl = false
  for (const character of raw) {
    const code = character.charCodeAt(0)
    // Control characters (and a run of them) become one space.
    if (code < 32 || code === 127) {
      if (!inControl) {
        line += ' '
      }
      inControl = true
    } else {
      line += character
      inControl = false
    }
  }
  return line.trim().slice(0, NAME_LIMIT).trim()
}

export type DevicesClient = {
  /** The signed-in person's own devices. */
  list(): Promise<CrmDevice[]>
  /** Adds this computer, or updates its name when it is already there. Never called on a page load. */
  register(device: { deviceId: string; name: string; platform?: string }): Promise<CrmDevice>
  /** Everyone's devices for an organisation admin, the person's own for anybody else (the CRM decides). */
  listByUser(): Promise<DevicesByUser>
  rename(id: string, name: string): Promise<CrmDevice>
  remove(id: string): Promise<void>
}

export function createDevicesClient(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init)
): DevicesClient {
  let csrf: string | null = null

  async function token(force: boolean): Promise<string> {
    if (csrf && !force) {
      return csrf
    }
    const response = await fetchImpl(CSRF_API, { cache: 'no-store' })
    failIfBad(response)
    const parsed = Csrf.safeParse(await readJson(response))
    if (!parsed.success) {
      throw new DevicesError('failed', 'CRM session unavailable')
    }
    csrf = parsed.data.csrfToken
    return csrf
  }

  async function send(method: string, path: string, body?: unknown): Promise<unknown> {
    const run = async (force: boolean): Promise<Response> =>
      fetchImpl(`${DEVICES_API}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          'x-csrf-token': await token(force),
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
    let response = await run(false)
    if (response.status === 403) {
      // A rotated CSRF token is the one 403 worth retrying, once, with a fresh token.
      csrf = null
      response = await run(true)
    }
    failIfBad(response)
    return readJson(response)
  }

  return {
    async list() {
      const response = await fetchImpl(DEVICES_API, { cache: 'no-store' })
      failIfBad(response)
      const parsed = DeviceList.safeParse(await readJson(response))
      if (!parsed.success) {
        throw new DevicesError('unavailable', 'The CRM sent an unexpected device list')
      }
      return parsed.data.devices.map(toDevice)
    },
    async register({ deviceId, name, platform }) {
      const clean = cleanDeviceName(name)
      if (!clean) {
        throw new DevicesError('failed', 'A device needs a name')
      }
      const parsed = Registered.safeParse(
        await send('POST', '', { deviceId, name: clean, ...(platform ? { platform } : {}) })
      )
      if (!parsed.success) {
        throw new DevicesError('unavailable', 'The CRM sent an unexpected answer')
      }
      return toDevice(parsed.data.device)
    },
    async listByUser() {
      const response = await fetchImpl(`${DEVICES_API}/users`, { cache: 'no-store' })
      failIfBad(response)
      const parsed = ByUser.safeParse(await readJson(response))
      if (!parsed.success) {
        throw new DevicesError('unavailable', 'The CRM sent an unexpected device list')
      }
      return {
        scope: parsed.data.scope,
        users: parsed.data.users.map((user) => ({
          userId: user.userId,
          name: user.name ?? '',
          email: user.email ?? null,
          devices: user.devices.map(toDevice)
        }))
      }
    },
    async rename(id, name) {
      const clean = cleanDeviceName(name)
      if (!clean) {
        throw new DevicesError('failed', 'A device needs a name')
      }
      const parsed = Renamed.safeParse(
        await send('PATCH', `/${encodeURIComponent(id)}`, { name: clean })
      )
      if (!parsed.success) {
        throw new DevicesError('unavailable', 'The CRM sent an unexpected answer')
      }
      return toDevice(parsed.data.device)
    },
    async remove(id) {
      await send('DELETE', `/${encodeURIComponent(id)}`)
    }
  }
}

function failIfBad(response: Response): void {
  if (response.ok) {
    return
  }
  if (response.status === 401) {
    throw new DevicesError('signed-out', 'Sign in to the CRM')
  }
  // 404: the Dev sign-in front does not pass the route yet, or the device is gone. 503: the CRM table is not
  // in the database yet.
  if (response.status === 404 || response.status === 503) {
    throw new DevicesError('unavailable', 'Devices are not available on this server yet')
  }
  throw new DevicesError('failed', `The CRM answered ${response.status}`)
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    // A server without the CRM front answers with a page, not data.
    throw new DevicesError('unavailable', 'Devices are not available on this server')
  }
}

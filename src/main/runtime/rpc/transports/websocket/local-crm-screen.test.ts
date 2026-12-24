import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWebClientListener } from './web-client-listener'

const APP = `export function createApp(settings) {
  return { handle: (request, response) => response.end('screen ' + settings.name + ' ' + request.url) }
}`

let profile: string
let server: Server
let base: string

beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'local-crm-screen-'))
  vi.stubEnv('ORCA_USER_DATA', profile)
  server = createServer(createWebClientListener(undefined))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await rm(profile, { recursive: true, force: true })
})

async function get(path: string): Promise<[number, string]> {
  const response = await fetch(base + path)
  return [response.status, await response.text()]
}

async function install(): Promise<void> {
  await mkdir(join(profile, 'crm-app'))
  await writeFile(join(profile, 'crm-app', 'sam-crm-app.mjs'), APP)
}

const turnOn = (): Promise<void> => writeFile(join(profile, 'crm-app.json'), '{"name":"one"}')

describe("this computer's own CRM screen", () => {
  it('changes nothing without the switch file, even when the files are there', async () => {
    await install()
    expect(await get('/orca-samcrm/ready')).toEqual([404, ''])
    expect(await get('/sam-crm/dashboard')).toEqual([404, ''])
  })

  it('answers only its own paths while switched on, and stops when the switch is removed', async () => {
    await install()
    await turnOn()
    for (const path of [
      '/sam-crm',
      '/sam-crm/dashboard?x=1',
      '/orca-samcrm/ready',
      '/orca-sign-in',
      '/orca-sign-out',
      '/orca-auth/profile'
    ]) {
      expect(await get(path)).toEqual([200, `screen one ${path}`])
    }
    for (const path of ['/sam-crmx', '/orca-auth/other', '/orca-session', '/assets/x.js']) {
      expect(await get(path)).toEqual([404, ''])
    }
    await rename(join(profile, 'crm-app.json'), join(profile, 'crm-app.json.off'))
    expect(await get('/orca-samcrm/ready')).toEqual([404, ''])
  })

  it('leaves the Notes relay its callers and takes what SamCRM pages ask for', async () => {
    await install()
    await turnOn()
    await writeFile(join(profile, 'crm-notes-relay.json'), '{"enabled":true}')
    const ask = async (path: string, headers: Record<string, string> = {}): Promise<string> => {
      const response = await fetch(base + path, { headers })
      return `${response.status} ${await response.text()}`
    }
    const signedIn = { cookie: '__Host-orca_crm_frame=x' }
    const fromCrm = { referer: `${base}/sam-crm/dashboard` }
    const fromOrca = { ...signedIn, referer: `${base}/?page=crm` }
    const relay = '401 {"error":"signed-out"}'

    // Orca's page and the phone app: the relay, as before, even with the screen signed in.
    expect(await ask('/sam-crm/api/auth/me', fromOrca)).toBe(relay)
    expect(await ask('/sam-crm/api/auth/me')).toBe(relay)
    expect(await ask('/sam-crm/api/auth/me', signedIn)).toBe(relay)
    expect(await ask('/sam-crm/api/org/projects', fromOrca)).toBe('404 {"error":"not-found"}')
    expect(await ask('/sam-crm/api/org/projects')).toBe('404 {"error":"not-found"}')

    // SamCRM's pages, and their downloads without a referrer: the screen.
    for (const [path, headers] of [
      ['/sam-crm/api/auth/me', fromCrm],
      ['/sam-crm/api/org/notes', { ...signedIn, ...fromCrm }],
      ['/sam-crm/api/org/documents/d1/download', signedIn]
    ] as const) {
      expect(await ask(path, headers)).toBe(`200 screen one ${path}`)
    }
  })

  it('serves as before when the files cannot be loaded, and tries again next time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await turnOn()
    expect(await get('/orca-samcrm/ready')).toEqual([404, ''])
    expect(warn).toHaveBeenCalledOnce()
    await install()
    expect((await get('/orca-samcrm/ready'))[0]).toBe(200)
  })
})

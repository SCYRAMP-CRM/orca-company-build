import { writeFixture } from './chat-names-write.test-fixture'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ChatNamesService } from './chat-names-service'
import { ChatNamesSignIn } from './chat-names-sign-in'

const PASSWORD = 'made-up-Passw0rd!'
const TOKEN = 'header.made-up-session.signature'
const LIST = {
  computers: [{ id: '1', deviceId: 'pc-0001', name: 'EXAMPLE-PC', lastSyncAt: null }],
  chats: [
    {
      deviceId: 'pc-0001',
      computerName: 'EXAMPLE-PC',
      chatId: 'chat-1',
      chatName: 'First chat',
      workspaceName: 'main',
      projectName: 'Ground',
      lastActiveAt: null
    }
  ]
}

/** A stand-in CRM: records every request and answers as the test says. */
let server: Server
let url = ''
let loginStatus = 200
let listStatus = 200
let list = LIST
let hold: Promise<void> | null = null
let requests: { method: string; path: string; cookie?: string; body: string }[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', async () => {
      requests.push({ method: req.method!, path: req.url!, cookie: req.headers.cookie, body })
      if (req.url === '/v1/auth/login') {
        res
          .writeHead(loginStatus, {
            'content-type': 'application/json',
            ...(loginStatus === 200 ? { 'set-cookie': `crm_token=${TOKEN}; Path=/; HttpOnly` } : {})
          })
          .end(JSON.stringify({ user: { fullName: 'Made Up' } }))
        return
      }
      await hold
      res
        .writeHead(listStatus, { 'content-type': 'application/json' })
        .end(JSON.stringify(listStatus === 200 ? list : { error: 'no' }))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server.close()
})

let dir = ''
const service = (crm = () => url): ChatNamesService =>
  new ChatNamesService(
    dir,
    async () => [],
    writeFixture,
    () => 'http://127.0.0.1:1',
    Date.now,
    new ChatNamesSignIn(crm)
  )

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'chat-names-sign-in-'))
  loginStatus = 200
  listStatus = 200
  list = LIST
  hold = null
  requests = []
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const written = (): string =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
    .join('\n')

describe('CRM sign-in for reading chat names', () => {
  it('lists the account’s chats with their Floors and writes no password or session', async () => {
    const chats = service()
    const answer = await chats.signIn('made-up', PASSWORD)

    expect(answer.failure).toBeNull()
    expect(answer.status.connected).toBe(true)
    expect(answer.status.signIn).toEqual({ name: 'Made Up' })
    expect(answer.status.chats).toEqual(LIST.chats)
    expect(written()).not.toContain(PASSWORD)
    expect(written()).not.toContain(TOKEN)
    expect(JSON.stringify(answer)).not.toContain(TOKEN)
    expect(JSON.stringify(answer)).not.toContain(PASSWORD)
  })

  it('asks only the login and the list, and sends nothing from this computer', async () => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    await chats.check()
    await chats.signOut()
    await chats.check()

    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'POST /v1/auth/login',
      'GET /v1/org/orca/chat-names',
      'GET /v1/org/orca/chat-names'
    ])
    expect(requests[1]?.cookie).toBe(`crm_token=${TOKEN}`)
    expect(requests[2]?.body).toBe('')
  })

  it('shows a change on the next round', async () => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    list = { ...LIST, chats: [{ ...LIST.chats[0]!, chatName: 'Renamed' }] }
    await chats.check()

    expect((await chats.status()).chats[0]?.chatName).toBe('Renamed')
  })

  it.each([
    [401, 'wrong'],
    [403, 'not-allowed'],
    [429, 'too-many'],
    [500, 'offline']
  ])('stays signed out when the login answers %i', async (status, failure) => {
    loginStatus = status
    const answer = await service().signIn('made-up', PASSWORD)

    expect(answer.failure).toBe(failure)
    expect(answer.status.signIn).toEqual({ name: null })
    expect(answer.status.chats).toEqual([])
    expect(requests).toHaveLength(1)
  })

  it('keeps no session for an account that cannot read chat names', async () => {
    listStatus = 401
    const answer = await service().signIn('made-up', PASSWORD)

    expect(answer.failure).toBe('not-allowed')
    expect(answer.status.signIn).toEqual({ name: null })
  })

  it.each([401, 403])('drops the list when the CRM ends the session with %i', async (status) => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    listStatus = status
    await chats.check()

    const after = await chats.status()
    expect(after.signIn).toEqual({ name: null })
    expect(after.problem).toBe('signed-out')
    expect(after.connected).toBe(false)
    expect(after.chats).toEqual([])
  })

  it('keeps the last list while the CRM cannot be reached', async () => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    listStatus = 500
    await chats.check()

    const after = await chats.status()
    expect(after.problem).toBe('offline')
    expect(after.chats).toEqual(LIST.chats)
  })

  it('does not come back from a read that was on its way at sign-out', async () => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    let release = (): void => {}
    hold = new Promise<void>((resolve) => (release = resolve))
    const reading = chats.check()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await chats.signOut()
    release()
    await reading

    const after = await chats.status()
    expect(after.signIn).toEqual({ name: null })
    expect(after.chats).toEqual([])
  })

  it('is signed out again after a restart', async () => {
    await service().signIn('made-up', PASSWORD)

    const after = await service().status()
    expect(after.signIn).toEqual({ name: null })
    expect(after.connected).toBe(false)
    expect(after.chats).toEqual([])
  })
})

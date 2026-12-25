import { writeFixture } from './chat-names-write.test-fixture'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ChatNameEntry, ChatNamesStatus } from '../../shared/chat-names/chat-names-contract'
import { ChatNamesService } from './chat-names-service'
import { ChatNamesSignIn } from './chat-names-sign-in'

const PASSWORD = 'made-up-Passw0rd!'
const TOKEN = 'header.made-up-session.signature'
const OTHER_TOKEN = 'header.made-up-other.signature'
const CSRF = 'a'.repeat(64)
const OTHER_PC = {
  id: '1',
  deviceId: 'pc-0001',
  name: 'EXAMPLE-PC',
  lastSyncAt: null
}
const OTHER_CHAT = {
  deviceId: 'pc-0001',
  computerName: 'EXAMPLE-PC',
  chatId: 'chat-1',
  chatName: 'First chat',
  workspaceName: 'main',
  projectName: 'Ground',
  lastActiveAt: null
}
const LIST = { computers: [OTHER_PC], chats: [OTHER_CHAT] }
const OWN: ChatNameEntry = {
  chatId: 'own-chat',
  chatName: 'Own chat',
  workspaceName: 'own',
  projectName: 'Own floor',
  lastActiveAt: null
}

/** A stand-in CRM: records every request and checks each as the CRM does. */
let server: Server
let url = ''
let loginStatus = 200
let listStatus = 200
let codeStatus = 201
let list = LIST
let hold: Promise<void> | null = null
let holdCode: Promise<void> | null = null
let requests: { method: string; path: string; cookie?: string; auth?: string; body: string }[] = []
/** What each account has been sent: account -> device -> chats. */
let sent = new Map<string, Map<string, ChatNameEntry[]>>()
let keys = new Map<string, string>()

const accountOf = (cookie = ''): string | null =>
  cookie.includes(`crm_token=${TOKEN}`)
    ? 'made-up'
    : cookie.includes(`crm_token=${OTHER_TOKEN}`)
      ? 'someone-else'
      : null

const listFor = (account: string): typeof LIST => {
  const own = [...(sent.get(account) ?? [])]
  const base = account === 'made-up' ? list : { computers: [], chats: [] }
  return {
    computers: [
      ...base.computers,
      ...own.map(([deviceId]) => ({ id: deviceId, deviceId, name: deviceId, lastSyncAt: null }))
    ],
    chats: [
      ...base.chats,
      ...own.flatMap(([deviceId, chats]) =>
        chats.map((chat) => ({
          ...(chat as typeof OTHER_CHAT),
          deviceId,
          computerName: deviceId
        }))
      )
    ]
  }
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', async () => {
      const { cookie, authorization: auth } = req.headers
      requests.push({ method: req.method!, path: req.url!, cookie, auth, body })
      const answer = (status: number, value: unknown, headers = {}): void => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers })
        res.end(JSON.stringify(value))
      }
      if (req.url === '/v1/auth/login') {
        const { username } = JSON.parse(body)
        const token = username === 'someone-else' ? OTHER_TOKEN : TOKEN
        answer(
          loginStatus,
          { user: { id: `id-${username}`, fullName: 'Made Up' } },
          loginStatus === 200 ? { 'set-cookie': `crm_token=${token}; Path=/; HttpOnly` } : {}
        )
        return
      }
      if (req.url === '/v1/orca-computer/chat-names') {
        const account = keys.get(auth?.replace('Orca-Computer ', '') ?? '')
        if (!account) {
          answer(401, { code: 'COMPUTER_KEY_INVALID' })
          return
        }
        const { deviceId, chats } = JSON.parse(body)
        sent.set(account, (sent.get(account) ?? new Map()).set(deviceId, chats))
        answer(200, listFor(account))
        return
      }
      const account = accountOf(cookie)
      if (!account) {
        answer(401, { error: 'Not authenticated' })
        return
      }
      if (req.url === '/v1/auth/csrf-token') {
        answer(200, { csrfToken: CSRF }, { 'set-cookie': `crm_csrf=${CSRF}; Path=/` })
        return
      }
      if (req.url === '/v1/org/orca/chat-names/computers' && req.method === 'POST') {
        await holdCode
        if (!cookie?.includes(`crm_csrf=${CSRF}`) || req.headers['x-csrf-token'] !== CSRF) {
          answer(403, { error: 'Invalid CSRF token' })
          return
        }
        const code = `key-${keys.size}-of-${account}.made-up-secret`
        keys.set(code, account)
        answer(codeStatus, codeStatus === 201 ? { code } : { error: 'no' })
        return
      }
      await hold
      answer(listStatus, listStatus === 200 ? listFor(account) : { error: 'no' })
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server.close()
})

let dir = ''
let own: ChatNameEntry[] = []
let clock = 0
const services: ChatNamesService[] = []
const service = (): ChatNamesService => {
  const made = new ChatNamesService(
    dir,
    async () => own,
    writeFixture,
    () => url,
    () => clock,
    new ChatNamesSignIn(() => url)
  )
  services.push(made)
  return made
}
/** Signs in and waits for the round that follows. */
const signIn = async (chats: ChatNamesService, username = 'made-up'): Promise<ChatNamesStatus> => {
  await chats.signIn(username, PASSWORD)
  await chats.check()
  return chats.status()
}
const sends = (): typeof requests =>
  requests.filter((request) => request.path === '/v1/orca-computer/chat-names')

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'chat-names-sign-in-'))
  loginStatus = 200
  listStatus = 200
  codeStatus = 201
  list = LIST
  hold = null
  holdCode = null
  requests = []
  sent = new Map()
  keys = new Map()
  own = [OWN]
  clock = Date.parse('2026-12-25T00:00:00.000Z')
})
afterEach(async () => {
  // Let the round a sign-in started finish before its folder goes.
  await Promise.all(services.splice(0).map((made) => made.signOut().then(() => made.check())))
  rmSync(dir, { recursive: true, force: true })
})

const written = (): string =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
    .join('\n')

describe('CRM sign-in for chat names', () => {
  it('lists the account’s chats with their Floors and writes no password, session or key', async () => {
    const chats = service()
    const answer = await chats.signIn('made-up', PASSWORD)
    await chats.check()
    const status = await chats.status()

    expect(answer.failure).toBeNull()
    expect(status.connected).toBe(true)
    expect(status.signIn).toEqual({ name: 'Made Up', sending: 'this-account' })
    expect(status.chats).toContainEqual(OTHER_CHAT)
    const key = [...keys.keys()][0]!
    for (const secret of [PASSWORD, TOKEN, key]) {
      expect(written()).not.toContain(secret)
      expect(JSON.stringify([answer, status])).not.toContain(secret)
    }
    expect(written()).not.toContain('id-made-up')
  })

  it('asks nothing and sends nothing before a sign-in', async () => {
    const chats = service()
    await chats.check()
    await chats.status()

    expect(requests).toEqual([])
  })

  it('sends this computer’s chat and Floor names with a key of its own', async () => {
    const chats = service()
    const status = await signIn(chats)

    const [send] = sends()
    expect(send?.method).toBe('PUT')
    expect(send?.cookie).toBeUndefined()
    expect(send?.auth).toBe(`Orca-Computer ${[...keys.keys()][0]}`)
    expect(JSON.parse(send!.body)).toEqual({
      deviceId: status.thisDeviceId,
      computerName: status.thisComputerName,
      chats: [OWN]
    })
    expect(new Set(requests.map((request) => `${request.method} ${request.path}`))).toEqual(
      new Set([
        'POST /v1/auth/login',
        'GET /v1/org/orca/chat-names',
        'GET /v1/auth/csrf-token',
        'POST /v1/org/orca/chat-names/computers',
        'PUT /v1/orca-computer/chat-names'
      ])
    )
  })

  it('lists its own chats under its own computer id, so they are not shown a second time', async () => {
    const chats = service()
    const status = await signIn(chats)

    const mine = status.chats.filter((chat) => chat.chatId === OWN.chatId)
    expect(mine.map((chat) => chat.deviceId)).toEqual([status.thisDeviceId])
  })

  it('sends again when the names change or after a minute, with the same key', async () => {
    const chats = service()
    await signIn(chats)
    await chats.check()
    expect(sends()).toHaveLength(1)
    own = [{ ...OWN, chatName: 'Renamed' }]
    await chats.check()
    clock += 60_000
    await chats.check()

    expect(sends()).toHaveLength(3)
    expect(keys.size).toBe(1)
  })

  it('stops sending at sign-out', async () => {
    const chats = service()
    await signIn(chats)
    await chats.signOut()
    own = [{ ...OWN, chatName: 'After sign-out' }]
    clock += 60_000
    const before = requests.length
    await chats.check()

    expect(requests).toHaveLength(before)
  })

  it('sends nothing when the person signs out while the key is being made', async () => {
    let release = (): void => {}
    holdCode = new Promise<void>((resolve) => (release = resolve))
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    const round = chats.check()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await chats.signOut()
    release()
    await round

    expect(sends()).toEqual([])
  })

  it('neither signs in nor sends after a restart', async () => {
    await signIn(service())
    const before = requests.length
    const restarted = service()
    clock += 60_000
    await restarted.check()

    expect(requests).toHaveLength(before)
    expect((await restarted.status()).signIn).toEqual({ name: null })
  })

  it('sends nothing from this computer for a second account', async () => {
    await signIn(service())
    const before = sends().length
    const status = await signIn(service(), 'someone-else')

    expect(status.signIn).toEqual({ name: 'Made Up', sending: 'other-account' })
    expect(status.chats).toEqual([])
    expect(sends()).toHaveLength(before)
    expect(sent.get('someone-else')).toBeUndefined()
    expect([...keys.values()]).toEqual(['made-up'])
  })

  it('sends again for the first account after another one signed in', async () => {
    await signIn(service())
    await signIn(service(), 'someone-else')
    const status = await signIn(service())

    expect(status.signIn?.sending).toBe('this-account')
    expect(sends()).toHaveLength(2)
  })

  it('leaves a computer connected with a code to its code', async () => {
    const chats = service()
    keys.set('entered.made-up-secret', 'made-up')
    await chats.connect('entered.made-up-secret')
    const status = await signIn(chats)

    expect(status.signIn?.sending).toBe('by-code')
    expect(new Set(sends().map((send) => send.auth))).toEqual(
      new Set(['Orca-Computer entered.made-up-secret'])
    )
    expect(requests.some((request) => request.path.endsWith('/computers'))).toBe(false)
  })

  it('stops until the next sign-in when the CRM no longer takes its key', async () => {
    const chats = service()
    await signIn(chats)
    keys.clear()
    clock += 60_000
    await chats.check()
    const before = sends().length
    clock += 60_000
    await chats.check()

    expect((await chats.status()).problem).toBe('disconnected')
    expect(sends()).toHaveLength(before)
  })

  it('says when the account has too many computers, and asks again only after a minute', async () => {
    codeStatus = 409
    const chats = service()
    const status = await signIn(chats)
    await chats.check()
    const asked = (): number =>
      requests.filter((request) => request.path.endsWith('/computers')).length

    expect(status.problem).toBe('too-many-computers')
    expect(asked()).toBe(1)
    clock += 60_000
    await chats.check()
    expect(asked()).toBe(2)
    expect(sends()).toEqual([])
  })

  it('shows a change on the next round', async () => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    list = { ...LIST, chats: [{ ...OTHER_CHAT, chatName: 'Renamed' }] }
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
    expect(sends()).toEqual([])
  })

  it('keeps no session for an account that cannot read chat names', async () => {
    listStatus = 401
    const answer = await service().signIn('made-up', PASSWORD)

    expect(answer.failure).toBe('not-allowed')
    expect(answer.status.signIn).toEqual({ name: null })
  })

  it.each([401, 403])(
    'drops the list and stops sending when the CRM answers %i',
    async (status) => {
      const chats = service()
      await signIn(chats)
      listStatus = status
      own = [{ ...OWN, chatName: 'After the end' }]
      const before = sends().length
      await chats.check()
      expect(sends()).toHaveLength(before)

      const after = await chats.status()
      expect(after.signIn).toEqual({ name: null })
      expect(after.problem).toBe('signed-out')
      expect(after.connected).toBe(false)
      expect(after.chats).toEqual([])
    }
  )

  it('keeps the last list while the CRM cannot be reached', async () => {
    const chats = service()
    await chats.signIn('made-up', PASSWORD)
    listStatus = 500
    await chats.check()

    const after = await chats.status()
    expect(after.problem).toBe('offline')
    expect(after.chats).toContainEqual(OTHER_CHAT)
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
})

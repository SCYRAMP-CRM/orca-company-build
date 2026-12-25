import { writeFixture } from './chat-names-write.test-fixture'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ChatNameEntry } from '../../shared/chat-names/chat-names-contract'
import type { RuntimeWorktreePsResult } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { chatNamesCrmUrl, crmNotesUrl } from './chat-names-crm'
import { ASK_EVERY_MS, ChatNamesService } from './chat-names-service'
import { chatNameSnapshot } from './chat-names-snapshot'
import { computerName, readOrCreateComputerId } from './computer-identity'

const CODE = `00000000-0000-4000-8000-000000000001.${'a'.repeat(43)}`

/** A stand-in CRM: records what arrives and answers as the test says. */
let server: Server
let url = ''
let answer = 200
/** Answers 400 to a send that holds a projectName, as a backend from before item 77 would. */
let refuseFloor = false
const received: { method: string; authorization?: string; body: unknown }[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let text = ''
    req.on('data', (chunk) => (text += chunk))
    req.on('end', () => {
      const body = text ? JSON.parse(text) : undefined
      received.push({ method: req.method!, authorization: req.headers.authorization, body })
      const chats = ((body?.chats ?? []) as ChatNameEntry[]).map(
        ({ projectName: _projectName, ...chat }) => ({
          ...chat,
          deviceId: body.deviceId,
          computerName: body.computerName
        })
      )
      const refused =
        refuseFloor &&
        req.method === 'PUT' &&
        ((body?.chats ?? []) as ChatNameEntry[]).some((chat) => 'projectName' in chat)
      res
        .writeHead(refused ? 400 : answer, { 'content-type': 'application/json' })
        .end(
          JSON.stringify(answer === 200 && !refused ? { computers: [], chats } : { error: 'no' })
        )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server.close()
})

let dir = ''
let chats: ChatNameEntry[] = []
let time = 1_000_000
const service = (crm = () => url): ChatNamesService =>
  new ChatNamesService(
    dir,
    async () => chats,
    writeFixture,
    crm,
    () => time
  )
const entry = (chatId: string, chatName: string): ChatNameEntry => ({
  chatId,
  chatName,
  workspaceName: 'Videos',
  lastActiveAt: '2026-12-16T10:00:00.000Z'
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'chat-names-'))
  chats = [entry('s-1', 'Lead Bot')]
  answer = 200
  received.length = 0
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('the computer id', () => {
  it('is made once and shared: an id another feature wrote is kept, never rewritten', async () => {
    const [first, ...others] = await Promise.all(
      Array.from({ length: 12 }, () => readOrCreateComputerId(dir))
    )
    expect(new Set([first, ...others]).size).toBe(1)
    expect(await readOrCreateComputerId(dir)).toBe(first)
    const file = join(dir, 'orca-computer.json')
    writeFileSync(file, '{"deviceId":"usage-page-id","extra":1}')
    expect(await readOrCreateComputerId(dir)).toBe('usage-page-id')
    expect(readFileSync(file, 'utf8')).toBe('{"deviceId":"usage-page-id","extra":1}')
    writeFileSync(file, '{}')
    await expect(readOrCreateComputerId(dir)).rejects.toThrow('no usable deviceId')
  })
})

describe('what leaves the computer', () => {
  const at = Date.parse('2026-12-16T10:00:00.000Z')
  const row = {
    orcaSessionId: 'term-1',
    paneKey: 'tab:leaf',
    updatedAt: at,
    conversationName: null,
    displayName: null,
    taskTitle: 'SECRET task instructions',
    prompt: 'SECRET prompt',
    lastAssistantMessage: 'SECRET reply',
    toolInput: 'SECRET input'
  }
  const snapshot = chatNameSnapshot({
    ps: {
      worktrees: [
        {
          worktreeId: 'w',
          displayName: 'Videos',
          agents: [row, { ...row, orcaSessionId: undefined }]
        }
      ]
    } as unknown as RuntimeWorktreePsResult,
    chats: [
      {
        orcaSessionId: 'chat-1',
        workspaceId: 'w',
        conversationName: 'Lead Bot',
        updatedAt: at + 1
      },
      { orcaSessionId: 'chat-2', workspaceId: 'gone', updatedAt: at - 1 }
    ],
    workspaceName: () => undefined
  })

  it('lists chats that have had no turn, and terminal agents', () => {
    expect(snapshot.map((chat) => [chat.chatId, chat.chatName, chat.workspaceName])).toEqual([
      ['chat-1', 'Lead Bot', 'Videos'],
      ['term-1', 'Videos', 'Videos'],
      ['chat-2', 'Unnamed workspace', 'Unnamed workspace']
    ])
  })

  it('is the chat id, two names and a time, whatever else the row holds', () => {
    for (const chat of snapshot) {
      expect(Object.keys(chat).sort()).toEqual(
        ['chatId', 'chatName', 'lastActiveAt', 'projectName', 'workspaceName'].sort()
      )
    }
    expect(JSON.stringify(snapshot)).not.toContain('SECRET')
  })
})

describe('the project name (item 77)', () => {
  const at = Date.parse('2026-12-17T10:00:00.000Z')
  const worktree = (worktreeId: string, repo: string | undefined, displayName: string) => ({
    worktreeId,
    displayName,
    repo,
    path: 'C:/secret/path',
    branch: 'secret-branch',
    agents: []
  })
  const ps = (...worktrees: ReturnType<typeof worktree>[]): RuntimeWorktreePsResult =>
    ({ worktrees }) as unknown as RuntimeWorktreePsResult

  it('is the display name of the project the workspace sits in, and nothing else of it', () => {
    const snapshot = chatNameSnapshot({
      ps: ps(worktree('w1', 'shared-project', 'feature-a'), worktree('w2', '  ', 'feature-b')),
      chats: [
        { orcaSessionId: 'a', workspaceId: 'w1', conversationName: 'A', updatedAt: at },
        { orcaSessionId: 'b', workspaceId: 'w2', conversationName: 'B', updatedAt: at - 1 },
        { orcaSessionId: 'c', workspaceId: 'gone', conversationName: 'C', updatedAt: at - 2 },
        { orcaSessionId: 'd', workspaceId: 'unknown', conversationName: 'D', updatedAt: at - 3 }
      ],
      workspaceName: (id) => (id === 'gone' ? 'Gone workspace' : undefined),
      projectName: (id) => (id === 'gone' ? 'late-project' : undefined)
    })
    expect(snapshot.map((chat) => [chat.chatId, chat.projectName])).toEqual([
      ['a', 'shared-project'],
      ['b', null],
      ['c', 'late-project'],
      ['d', null]
    ])
    const text = JSON.stringify(snapshot)
    for (const secret of ['secret/path', 'secret-branch']) {
      expect(text).not.toContain(secret)
    }
    for (const chat of snapshot) {
      expect(Object.keys(chat).sort()).toEqual(
        ['chatId', 'chatName', 'lastActiveAt', 'projectName', 'workspaceName'].sort()
      )
    }
  })

  it('also names the project of a terminal agent', () => {
    const snapshot = chatNameSnapshot({
      ps: {
        worktrees: [
          {
            ...worktree('w1', 'shared-project', 'feature-a'),
            agents: [
              {
                orcaSessionId: 'term-9',
                paneKey: 'tab:leaf',
                updatedAt: at,
                conversationName: 'Term',
                displayName: null,
                taskTitle: 'SECRET task'
              }
            ]
          }
        ]
      } as unknown as RuntimeWorktreePsResult,
      chats: [],
      workspaceName: () => undefined
    })
    expect(snapshot).toEqual([
      {
        chatId: 'term-9',
        chatName: 'Term',
        workspaceName: 'feature-a',
        projectName: 'shared-project',
        lastActiveAt: new Date(at).toISOString()
      }
    ])
  })

  it('is sent to the CRM; a backend that does not know it, and an answer without it, do not break the list', async () => {
    chats = [{ ...entry('s-1', 'Lead Bot'), projectName: 'shared-project' }]
    const names = service()
    await names.connect(CODE)
    expect((received[0].body as { chats: { projectName?: string }[] }).chats[0].projectName).toBe(
      'shared-project'
    )
    // The stand-in's answer carries no projectName at all, as an older backend's would not.
    expect((await names.status()).problem).toBeNull()
    expect((await names.status()).chats[0].chatName).toBe('Lead Bot')
    expect((await names.status()).chats[0].projectName).toBeUndefined()
  })

  it('is sent again without the project name when the CRM refuses the field, and stays that way', async () => {
    chats = [{ ...entry('s-1', 'Lead Bot'), projectName: 'shared-project' }]
    refuseFloor = true
    try {
      const names = service()
      await names.connect(CODE)
      expect(received).toHaveLength(2)
      expect((received[1].body as { chats: object[] }).chats[0]).not.toHaveProperty('projectName')
      expect((await names.status()).problem).toBeNull()
      received.length = 0
      time += ASK_EVERY_MS + 1
      await names.check()
      expect(received).toHaveLength(1)
      expect((received[0].body as { chats: object[] }).chats[0]).not.toHaveProperty('projectName')
    } finally {
      refuseFloor = false
    }
  })
})

describe('sending and the saved copy', () => {
  it('sends nothing until a code is entered', async () => {
    await service().check()
    expect(received).toEqual([])
  })

  it('sends on connect, then only on a change or once a minute', async () => {
    const names = service()
    const status = await names.connect(CODE)
    expect(status).toMatchObject({ connected: true, problem: null })
    expect(status.chats.map((chat) => chat.chatName)).toEqual(['Lead Bot'])
    expect(received[0]).toMatchObject({ method: 'PUT', authorization: `Orca-Computer ${CODE}` })
    expect(Object.keys(received[0].body as object).sort()).toEqual(
      ['chats', 'computerName', 'deviceId'].sort()
    )
    expect(JSON.stringify(status)).not.toContain('a'.repeat(43))
    await names.check()
    expect(received).toHaveLength(1)
    chats = [entry('s-1', 'Renamed')]
    await names.check()
    time += ASK_EVERY_MS
    await names.check()
    expect(received).toHaveLength(3)
  })

  it('keeps its copy while the CRM is away, and sends the latest list when it returns', async () => {
    let address = url
    const names = service(() => address)
    await names.connect(CODE)
    address = 'http://127.0.0.1:1'
    chats = [entry('s-1', 'Changed offline'), entry('s-2', 'New offline')]
    await names.check()
    expect(await names.status()).toMatchObject({ connected: true, problem: 'offline' })
    expect((await names.status()).chats.map((chat) => chat.chatName)).toEqual(['Lead Bot'])
    // A restart while offline loses nothing: the key and the copy are on disk.
    const again = service(() => address)
    expect((await again.status()).chats).toHaveLength(1)
    address = url
    await again.check()
    expect(await again.status()).toMatchObject({ problem: null })
    expect((await again.status()).chats.map((chat) => chat.chatName)).toEqual([
      'Changed offline',
      'New offline'
    ])
  })

  it('names why a send was refused, and stops sending with a dead code', async () => {
    const names = service()
    for (const [code, problem] of [
      [503, 'not-set-up'],
      [409, 'other-computer'],
      [500, 'offline'],
      [400, 'refused']
    ] as const) {
      answer = code
      expect((await names.connect(CODE)).problem).toBe(problem)
    }
    answer = 401
    expect(await names.connect(CODE)).toMatchObject({ connected: false, problem: 'disconnected' })
    received.length = 0
    await names.check()
    expect(received).toEqual([])
  })

  it('removes the key and the copy on disconnect, but not while the CRM cannot be told', async () => {
    let address = url
    const names = service(() => address)
    await names.connect(CODE)
    address = 'http://127.0.0.1:1'
    expect(await names.disconnect()).toMatchObject({ connected: true, problem: 'offline' })
    address = url
    received.length = 0
    expect(await names.disconnect()).toMatchObject({ connected: false, chats: [] })
    expect(received.map((request) => request.method)).toEqual(['DELETE'])
  })
})

describe('before a code is entered', () => {
  it('asks the CRM nothing, and leaves unsent a code saved by a build with no CRM', async () => {
    const names = service()
    await names.check()
    const old = { code: CODE, lastSentAt: null, problem: 'offline', computers: [], chats: [] }
    await writeFixture(dir, 'state', old)
    await names.check()
    expect(await names.status()).toMatchObject({ connected: false })
    expect(received).toEqual([])

    await names.connect(CODE)
    expect(received.map((request) => request.method)).toEqual(['PUT'])
  })
})

describe('the CRM address', () => {
  it('is the live CRM unless a test or https says otherwise', () => {
    expect(chatNamesCrmUrl('')).toMatch(/^https:\/\/(?!crm\.invalid)/)
    expect(chatNamesCrmUrl('http://127.0.0.1:5000/x')).toBe('http://127.0.0.1:5000')
    expect(() => chatNamesCrmUrl('http://example.test')).toThrow('https')
  })

  it('is not given to the Notes relay', () => {
    expect(crmNotesUrl('')).toBe('https://crm.invalid')
    expect(crmNotesUrl('http://127.0.0.1:5000/x')).toBe('http://127.0.0.1:5000')
  })
})

describe('where the other computers open', () => {
  it('is kept on this computer: in the status, across a new code, never sent to the CRM', async () => {
    const names = service()
    await names.connect(CODE)
    expect(
      (await names.setComputerAddress('lap-id', 'lap.example.ts.net:16788')).addresses
    ).toEqual({
      'lap-id': 'https://lap.example.ts.net:16788'
    })
    await names.disconnect()
    await names.connect(CODE)
    expect((await names.status()).addresses).toEqual({
      'lap-id': 'https://lap.example.ts.net:16788'
    })
    expect(JSON.stringify(received)).not.toContain('lap.example.ts.net')
  })
  it('refuses an address that is not a web address', async () => {
    await expect(service().setComputerAddress('lap-id', 'javascript:alert(1)')).rejects.toThrow(
      'not a web address'
    )
    expect((await service().status()).addresses).toEqual({})
  })
})

describe('the device name', () => {
  it('is the computer’s own name, or the owner’s ORCA_COMPUTER_NAME, and is sent as the key’s computer name', async () => {
    expect(computerName({ ORCA_COMPUTER_NAME: '  Laptop  ' })).toBe('Laptop')
    expect(computerName({ ORCA_COMPUTER_NAME: '   ' })).toBe(hostname() || 'Unnamed computer')
    const names = service()
    expect((await names.status()).thisComputerName).toBe(computerName())
    await names.connect(CODE)
    expect((received[0].body as { computerName: string }).computerName).toBe(computerName())
  })
})

import { join, resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { afterEach, expect, it, vi } from 'vitest'
import * as paths from '../orca-profiles/profile-storage-paths'
import SyncDatabase from '../sqlite/sync-database'
import {
  agentsServiceFor,
  closeAgentsServices,
  prepareAgentAccess,
  resolveAgentActor
} from './agents-host'
import { deviceAccessOf } from './agents-member-gate'
import { AGENTS_METHODS } from '../runtime/rpc/methods/agents/agents-methods'
import * as entries from '../worker-threads/worker-thread-entry-path'
import { agentChatAccess } from './agents-session-access'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../shared/agent-session/journal/agent-session-journal-types'
import { makeTestBot } from '../bots/bot.test-fixture'
import { botMailSession, botMailSessionStillCurrent } from '../bots/bot-mail-chat'
import { deleteOrcaChat } from '../native-chat/chat-deletion/orca-chat-delete'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeAgentsPorts } from './agents-runtime-ports'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { HOST_TEST_SESSION as SESSION } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { botChatForOpen, botChatTakingMailNow } from '../runtime/rpc/methods/bots-chat-reach'
import { prepareChatMerge } from './agents-merge-runtime'

let rig: QueuedMessageTestRig | undefined
let db: OrchestrationDb | undefined

afterEach(async () => {
  setStructuredAgentSessionHost(null)
  await closeAgentsServices()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await rig?.dispose()
  db?.close()
})

async function workerProfile() {
  const { chat, runtime } = await setup()
  const output = join(chat.root, 'bots-db-worker-entry.js')
  await build({
    entryPoints: [resolve('src/main/bots/db-worker/bots-db-worker-entry.ts')],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
  vi.spyOn(entries, 'resolveWorkerThreadEntryPath').mockReturnValue(output)
  vi.spyOn(paths, 'getProfileUserDataPath').mockReturnValue(chat.root)
  for (const name of ['STORE', 'CACHE', 'PENDING']) {
    vi.stubEnv(`ORCA_AGENTS_${name}_ROOT`, join(chat.root, name))
  }
  const client = await agentsServiceFor(runtime)
  const owner = await client.remote.ensureOwnerUser('one', 'Owner')
  return { chat, runtime, client, owner }
}

it('honors explicit owner, member and revoked bindings without provisioning unrelated devices', async () => {
  const { chat, client, owner, runtime } = await workerProfile()
  const bind = AGENTS_METHODS.find((method) => method.name === 'agents.users.bind')!
  const local = {
    runtime,
    callerScope: { kind: 'owner' as const },
    caller: { kind: 'local-cli' as const }
  }
  const paired = (pairedDeviceId: string) => ({
    runtime,
    pairedDeviceId,
    callerScope: { kind: 'runtime-paired' as const, grants: [] }
  })
  await bind.handler(
    {
      deviceId: 'owner-device',
      userId: owner.userId,
      displayName: owner.displayName,
      role: 'owner'
    },
    local
  )
  expect(await resolveAgentActor(client, paired('owner-device'))).toMatchObject({
    userId: 'one',
    role: 'owner'
  })
  await expect(resolveAgentActor(client, paired('unbound-device'))).rejects.toMatchObject({
    code: 'unauthenticated'
  })
  expect(await deviceAccessOf(runtime, 'member-device')).toBe('full')
  await bind.handler(
    { deviceId: 'member-device', userId: 'member', displayName: 'Member', role: 'member' },
    local
  )
  expect(await deviceAccessOf(runtime, 'member-device')).toBe('restricted')
  await expect(
    bind.handler(
      { deviceId: 'new-device', userId: 'one', displayName: 'Owner', role: 'owner' },
      paired('member-device')
    )
  ).rejects.toMatchObject({ code: 'forbidden' })
  await client.remote.unbindDevice(owner, 'owner-device')
  expect(client.current().isProvisioned()).toBe(false)
  await closeAgentsServices()
  vi.stubEnv('ORCA_AGENTS_STORE_ROOT', join(chat.root, 'cold-start'))
  expect(await deviceAccessOf(runtime, 'owner-device')).toBe('restricted')
  expect(await deviceAccessOf(runtime, 'member-device')).toBe('restricted')
  expect(await deviceAccessOf(runtime, 'unbound-device')).toBe('full')
  const reopened = await agentsServiceFor(runtime)
  expect(reopened.current().isProvisioned()).toBe(false)
  await expect(resolveAgentActor(reopened, paired('owner-device'))).rejects.toMatchObject({
    code: 'revoked'
  })
})

it('cannot provision a previously authorized device after its binding is revoked in flight', async () => {
  const { chat, client, owner } = await workerProfile()
  const entry = { deviceId: 'synthetic-device', userId: 'two', displayName: 'Person' }
  const folder = join(chat.root, 'agents')
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'device-bindings.json'), JSON.stringify({ devices: [entry] }))
  const { file } = await client.remote.provisioning()
  expect(file.state).toBe('ok')
  await client.remote.unbindDevice(owner, entry.deviceId)
  await expect(client.remote.provisionDevice(entry)).rejects.toMatchObject({ code: 'revoked' })
  expect(client.current().deviceRole(entry.deviceId)).toBe('revoked')
})

it('protects a linked former Home across a restart even after its agent leaves the catalog', async () => {
  const { chat, runtime, client, owner } = await workerProfile()
  expect((await client.remote.listInstances(owner, {})).items.map((bot) => bot.id)).toContain('bot')
  await closeAgentsServices()
  const stored = new SyncDatabase(join(chat.root, 'bot-items.sqlite'))
  try {
    stored
      .prepare(`INSERT INTO agents_chat_merge
      (instance_id, source_chat_id, destination_chat_id, source_name, destination_name,
       through_session_id, through_sequence, direct, quit, merged_at)
      VALUES ('old-bot', ?, 'other-chat', 'Home', 'Other', ?, 3, 1, 0, 1)`)
      .run(SESSION, SESSION)
  } finally {
    stored.close()
  }
  runtime.bots.list = () => []
  vi.stubEnv('ORCA_AGENTS_STORE_ROOT', join(chat.root, 'other-object-root'))
  await prepareAgentAccess(runtime)
  chat.host.deps.agentChats = agentChatAccess(runtime)
  expect(await deleteOrcaChat(runtime, SESSION)).toEqual({ outcome: 'refused', reason: 'merged' })
  expect(chat.host.deps.agentChats.protectedThrough(SESSION)).toBe(3)
})

async function setup() {
  rig = await createQueuedMessageTestRig({
    location: {
      workspaceKind: 'folder',
      workspaceId: 'folder:one',
      executionHostId: 'local',
      wslDistro: null
    }
  })
  const mailbox = new OrchestrationDb(':memory:')
  db = mailbox
  const bot = makeTestBot({ id: 'bot', folderWorkspaceId: 'one' })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: real session host and mailbox, with a local bot fixture.
  const runtime = {
    ensureStructuredAgentSessionHost: async () => {},
    getOrchestrationDb: () => mailbox,
    listAutomations: () => [],
    bots: { list: () => [bot] },
    lookAround: { botOfLook: () => null, botOfTidyUp: () => null }
  } as unknown as OrcaRuntimeService
  setStructuredAgentSessionHost(rig.host)
  const prepare = () => prepareChatMerge(runtime, [SESSION])
  await eventually(async () => expect((await prepare())(SESSION).busy).toBe(false))
  return { prepare, chat: rig, mailbox, runtime, bot }
}

it('does not accept an old idle snapshot while a send is being admitted or the chat holds follow-ups', async () => {
  const { prepare, chat } = await setup()
  const check = await prepare()
  expect(check(SESSION).busy).toBe(false)
  const started = chat.workingSend()
  expect(check(SESSION).busy).toBe(true)
  await started
  await chat.send('Please keep this question.').result
  expect((await prepare())(SESSION).busy).toBe(true)
  expect(await chat.drafts()).toHaveLength(1)
})

it('waits for the answer to an incoming question even when the question was already read', async () => {
  const { prepare, mailbox } = await setup()
  const check = await prepare()
  mailbox.admitBotRequest({
    rootKey: 'question',
    fromBotId: 'asker',
    toBotId: 'bot',
    purpose: 'question',
    depth: 1,
    record: '{}',
    message: {
      id: 'question',
      from: 'asker',
      to: `orca_session_id:${SESSION}`,
      type: 'question',
      subject: 'Continue?'
    }
  })
  mailbox.db.prepare("UPDATE messages SET read = 1 WHERE id = 'question'").run()
  expect(check(SESSION).busy).toBe(true)
  mailbox.recordBotRequestOutcome('question', 'answered')
  expect(check(SESSION).busy).toBe(false)
})

it('keeps an archived journal readable through its handoff while refusing deletion, reveal and late sends', async () => {
  const { chat, prepare, runtime, bot } = await setup()
  await chat.host.setSessionTabVisibility(SESSION, true)
  const append = (text: string) =>
    chat
      .journal()
      .appendItem(
        { provider: 'orca', clientMessageId: text },
        { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text }] },
        { fence: 1, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
  await append('before')
  const { throughSequence, throughSessionId } = (await prepare())(SESSION)
  expect(throughSequence).toBeGreaterThan(0)
  await append('after')
  chat.host.deps.agentChats = {
    retired: (id) => id === SESSION,
    protectsHistory: (id) => id === SESSION,
    protectedThrough: () => throughSequence,
    mailDestination: () => 'other-lead'
  }
  expect(await deleteOrcaChat(runtime, SESSION)).toEqual({ outcome: 'refused', reason: 'merged' })
  expect(chat.host.listSessionTabs()).toEqual([])
  expect(await botChatForOpen(runtime, bot, SESSION)).toBeNull()
  expect(botChatTakingMailNow(runtime, bot, SESSION)).toBeNull()
  await expect(chat.host.revealSession(SESSION)).rejects.toThrow()
  expect((await chat.send('late', undefined, { internal: true }).result).ok).toBe(false)
  const history = await runtimeAgentsPorts(runtime).chats.read({
    chatId: SESSION,
    throughSessionId,
    throughSequence,
    limit: 100
  })
  expect(history.messages.map((message) => message.text)).toEqual(['before'])
})

it('rechecks the current owner of item mail after a handoff', async () => {
  const { chat, runtime, bot } = await setup()
  await chat.host.setSessionTabVisibility(SESSION, true)
  chat.host.deps.agentChats = {
    retired: (id) => id === 'old-lead',
    protectsHistory: () => true,
    protectedThrough: () => null,
    mailDestination: (id) => (id === 'old-lead' ? SESSION : id)
  }
  expect(await botMailSession(runtime, bot, 'old-lead')).toBe(SESSION)
  expect(botMailSessionStillCurrent(runtime, bot.id, 'old-lead', 'old-lead')).toBe(false)
  expect(botMailSessionStillCurrent(runtime, bot.id, 'old-lead', SESSION)).toBe(true)
})

import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { expect, it, onTestFinished, vi } from 'vitest'
import {
  ORCA_AGENT_SESSION_ID_ENV,
  BOT_TOOLS_TOKEN_ENV
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { ORCA_ACCOUNT_SCOPED_PUBLICATION_CAPABILITY } from '../../../shared/orca-account-runtime-capabilities'
import { assertPublicationAccount } from '../../../shared/orca-profiles/orca-publication-account'
import { BotToolAdd } from '../../../shared/rpc-contract/bots-tools-params'
import { RuntimeClient } from '../../runtime/client'
import { registerArtifactSetupTools } from './artifact-setup-tools'
import { readBotImportFile } from './bot-import-file'

async function temporaryDirectory() {
  const root = await mkdtemp(join(tmpdir(), 'orca-setup-tools-'))
  onTestFinished(() => rm(root, { force: true, recursive: true }))
  return root
}

it('publishes only approved workspace bytes and refuses a changed account, an unapproved action and escape paths', async () => {
  const parent = await temporaryDirectory()
  const root = join(parent, 'workspace')
  await mkdir(root)
  await writeFile(join(root, 'report.md'), '# Draft approved for publication')
  await writeFile(join(parent, 'outside.md'), '# Private adjacent workspace')
  await symlink(parent, join(root, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')

  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, 'active-session')
  vi.stubEnv(BOT_TOOLS_TOKEN_ENV, undefined)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const server = new McpServer({ name: 'artifact-test', version: '1' })
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  let userId = 'account-a'
  let allowSharing = false
  const writes: unknown[] = []
  vi.spyOn(runtime, 'call').mockImplementation(async (method, params) => {
    let result: unknown
    switch (method) {
      case 'status.get':
        result = { capabilities: [ORCA_ACCOUNT_SCOPED_PUBLICATION_CAPABILITY] }
        break
      case 'settings.get':
        result = { settings: { artifactSharingEnabled: allowSharing } }
        break
      case 'orcaAccount.status':
        result = { userId, state: 'signed-in', orgId: 'org-1' }
        break
      case 'orchestration.partyLocation':
        result = {
          location: { kind: 'chat', sessionId: 'active-session', worktreeId: 'workspace' }
        }
        break
      case 'worktree.show':
        result = { worktree: { path: root, hostId: 'local' } }
        break
      case 'artifacts.share':
        writes.push(params)
        result = {
          status: 'ok',
          value: {
            artifact: { slug: 'fixture', editToken: 'fixture-private-edit-token' },
            shareUrl: 'https://example.invalid/artifact'
          }
        }
        break
      default:
        throw new Error('Unexpected runtime method')
    }
    return { id: 'test', ok: true, _meta: { runtimeId: 'test' }, result }
  })
  registerArtifactSetupTools(server, runtime, 'owner')
  const client = new Client(
    { name: 'artifact-client', version: '1' },
    { capabilities: { elicitation: { form: {} } } }
  )
  const [clientWire, serverWire] = InMemoryTransport.createLinkedPair()
  onTestFinished(async () => {
    await client.close()
    await server.close()
  })
  await server.connect(serverWire)
  await client.connect(clientWire)
  let answer: 'decline' | 'switch-account' | 'approve' = 'decline'
  client.setRequestHandler(ElicitRequestSchema, async () => {
    if (answer === 'decline') {
      return { action: 'decline' }
    }
    if (answer === 'switch-account') {
      userId = 'account-b'
    } else {
      await writeFile(join(root, 'report.md'), '# Edited while the prompt was open')
    }
    return { action: 'accept', content: { decision: 'confirm' } }
  })
  const share = (file: string) => client.callTool({ name: 'share_artifact', arguments: { file } })
  expect((await share('report.md')).isError).toBe(true)
  allowSharing = true
  expect((await share('../outside.md')).isError).toBe(true)
  expect((await share('outside/outside.md')).isError).toBe(true)
  expect((await share('report.md')).isError).toBe(true)
  answer = 'switch-account'
  expect((await share('report.md')).isError).toBe(true)
  expect(writes).toEqual([])
  userId = 'account-a'
  answer = 'approve'
  const published = await share('report.md')
  expect(published.isError).toBeUndefined()
  expect(JSON.stringify(published.content)).not.toContain('fixture-private-edit-token')
  expect(writes).toEqual([
    expect.objectContaining({
      sourceKey: join(root, 'report.md'),
      content: '# Draft approved for publication',
      expectedAccount: { userId: 'account-a', orgId: 'org-1' }
    })
  ])
  expect(() =>
    assertPublicationAccount(
      { userId: 'account-a', orgId: 'org-1' },
      {
        userId: 'account-a',
        activeOrgId: 'another-org'
      }
    )
  ).toThrow('account changed')
})

it('limits bot import reads to owner-selected source files and sanitizes content', async () => {
  const parent = await temporaryDirectory()
  const root = join(parent, 'old-bot')
  await mkdir(root)
  const outside = join(parent, 'outside.md')
  await writeFile(outside, 'private adjacent file')
  await writeFile(
    join(root, 'SOUL.md'),
    'Give brief answers.\napiKey: fake-key-fixture-with-enough-characters'
  )
  await writeFile(join(root, '.env'), 'SHOULD_NEVER_BE_READ=1')
  await symlink(parent, join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
  const source = { path: root }
  const body = await readBotImportFile(source, 'SOUL.md')
  expect(body).toMatchObject({ kind: 'text', leftOut: 1 })
  expect(JSON.stringify(body)).toContain('Give brief answers.')
  expect(JSON.stringify(body)).not.toContain('fake-key-fixture')
  await expect(readBotImportFile(source, '.env')).rejects.toThrow()
  await expect(readBotImportFile(source, outside)).rejects.toThrow()
  await expect(readBotImportFile(source, 'escape/outside.md')).rejects.toThrow()
  await expect(readBotImportFile({ ...source, files: [outside] }, outside)).resolves.toMatchObject({
    text: 'private adjacent file'
  })
})

it('accepts only credential-free remote MCP configuration in a scoped bot request', () => {
  const caller = { callerSessionId: 'bot-home', botToken: 'fixture-bot-token' }
  const config = { name: 'fixture', url: 'https://mcp.example.invalid/server' }
  expect(BotToolAdd.safeParse({ ...caller, config }).success).toBe(true)
  for (const invalid of [
    { ...config, url: 'https://user:fixture@mcp.example.invalid/server' },
    { ...config, url: 'https://mcp.example.invalid/server?token=fixture' },
    { ...config, headers: [{ key: 'Authorization', value: 'fixture' }] },
    { name: 'fixture', command: 'program', args: [], env: [] }
  ]) {
    expect(BotToolAdd.safeParse({ ...caller, config: invalid }).success).toBe(false)
  }
  expect(BotToolAdd.safeParse({ ...caller, botId: 'another-bot', config }).success).toBe(false)
})

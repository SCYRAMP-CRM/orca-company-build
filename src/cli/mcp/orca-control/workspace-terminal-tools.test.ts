import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { expect, it, vi } from 'vitest'
import { normalizeWorkspaceAttachmentUpdate } from '../../../shared/workspace-attachments/workspace-attachments'
import {
  WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY,
  WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY
} from '../../../shared/workspace-attachments/workspace-attachment-capabilities'
import { FolderWorkspaceUpdate } from '../../../shared/rpc-contract/workspaces/folder-workspace-params'
import { WorktreeCreate } from '../../../shared/rpc-contract/workspaces/worktree-create-params'
import { registerWorkspaceTools } from './workspace-tools'
import { getWorkspaceReferenceIdentity } from '../../../shared/workspace-attachments/workspace-reference-identity'
import type { WorkspaceAttachment } from '../../../shared/worktree/types'
import { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { registerWorkspaceTerminalTools } from './workspace-terminal-tools'

async function connect(
  runtime: RuntimeClient,
  principal: 'owner' | 'bot',
  approve: () => boolean = () => false
) {
  const server = new McpServer({ name: 'workspace-tools-test', version: '1.0.0' })
  const client = new Client(
    { name: 'fixture', version: '1.0.0' },
    { capabilities: { elicitation: { form: {} } } }
  )
  client.setRequestHandler(ElicitRequestSchema, () =>
    approve() ? { action: 'accept', content: { decision: 'confirm' } } : { action: 'decline' }
  )
  if (principal === 'owner') {
    registerWorkspaceTools(server, runtime)
  }
  registerWorkspaceTerminalTools(server, runtime, principal)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return {
    client,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args })
      if (!Array.isArray(result.content) || result.content[0]?.type !== 'text') {
        throw new Error('Orca tool returned no text result')
      }
      const body: unknown = JSON.parse(result.content[0].text)
      return { error: result.isError === true, body }
    },
    async close() {
      await client.close()
      await server.close()
    }
  }
}

function reply(runtimeId: string, result: unknown) {
  return { id: 'fixture', ok: true as const, _meta: { runtimeId }, result }
}

it('scopes terminal controls to an approved live handle and its answering runtime', async () => {
  vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  const terminal = { handle: 'term_fixture', worktreeId: 'fixture::/linked', preview: 'private' }
  let stale = false
  let approving = false
  let runtimeId = 'fixture-a'
  let closes = 0
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method, _, options) => {
    if (method === 'terminal.show') {
      if (stale) {
        throw new RuntimeClientError('terminal_handle_stale', 'stale')
      }
      return reply('fixture-a', { terminal })
    }
    options?.requestSelection?.paramsForStatus({ runtimeId })
    if (method === 'terminal.close') {
      closes += 1
      return reply(runtimeId, {
        close: { handle: terminal.handle, ptyKilled: false, ptyStopVerdict: 'unverifiable' }
      })
    }
    if (method === 'terminal.read') {
      return reply(runtimeId, { terminal: { tail: ['old host history'] } })
    }
    throw new Error('Unexpected fixture operation')
  })
  const owner = await connect(runtime, 'owner', () => approving)
  const bot = await connect(runtime, 'bot')
  try {
    const args = { workspaceId: terminal.worktreeId, terminal: terminal.handle }
    expect(bot.client.getServerCapabilities()?.tools).toBeUndefined()
    expect(
      await owner.call('read_terminal', { ...args, workspaceId: 'wrong::/linked' })
    ).toMatchObject({
      error: true,
      body: { code: 'terminal_outside_workspace' }
    })
    expect(await owner.call('read_terminal', { ...args, screen: true })).toMatchObject({
      error: true,
      body: { code: 'incompatible_runtime' }
    })

    expect(await owner.call('close_terminal', args)).toMatchObject({
      error: true,
      body: { code: 'human_confirmation_required' }
    })
    approving = true
    runtimeId = 'fixture-b'
    expect(await owner.call('close_terminal', args)).toMatchObject({
      error: true,
      body: { code: 'runtime_changed' }
    })
    stale = true
    expect(await owner.call('close_terminal', args)).toMatchObject({
      error: true,
      body: { code: 'terminal_handle_stale' }
    })
    expect(closes).toBe(0)
    stale = false
    runtimeId = 'fixture-a'
    expect(await owner.call('close_terminal', args)).toMatchObject({
      error: false,
      body: { stopConfirmed: false, ptyStopVerdict: 'unverifiable' }
    })
    expect(closes).toBe(1)
  } finally {
    await bot.close()
    await owner.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})

it('applies a scoped reference delta without replacing a concurrent link or selection', async () => {
  vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  const workspaceId = 'folder:fixture'
  const selected: WorkspaceAttachment = {
    provider: 'github',
    type: 'issue',
    number: 1,
    url: 'https://github.com/orca/test/issues/1'
  }
  const concurrent: WorkspaceAttachment = {
    provider: 'github',
    type: 'issue',
    number: 2,
    url: 'https://github.com/orca/test/issues/2'
  }
  const added = 'https://github.com/orca/test/issues/3'
  let state: { linkedItems?: WorkspaceAttachment[]; linkedIssue?: number | null } = {
    linkedItems: [selected],
    linkedIssue: selected.number
  }
  let capable = false
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
    if (method === 'reference.list') {
      return reply('fixture', {
        worktree: { id: workspaceId, kind: 'folder' },
        references: (state.linkedItems ?? []).map((item) => ({
          ...item,
          key: getWorkspaceReferenceIdentity(item),
          selected: item.number === state.linkedIssue
        }))
      })
    }
    if (method !== 'folderWorkspace.update') {
      throw new Error('Unexpected fixture operation')
    }
    const selectedRequest = options?.requestSelection?.paramsForStatus({
      runtimeId: 'fixture',
      capabilities: capable ? [WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY] : []
    })
    const request = FolderWorkspaceUpdate.parse(selectedRequest ?? params)
    if (request.folderWorkspaceId !== 'fixture') {
      throw new Error('Wrong folder')
    }
    const current = { ...state, linkedItems: [selected, concurrent] }
    state = { ...current, ...normalizeWorkspaceAttachmentUpdate(current, request.updates) }
    return reply('fixture', {})
  })
  const owner = await connect(runtime, 'owner')
  try {
    expect(
      await owner.call('add_workspace_references', { workspaceId, urls: [added] })
    ).toMatchObject({
      error: true,
      body: { code: 'incompatible_runtime' }
    })
    expect((state.linkedItems ?? []).map((item) => item.url)).toEqual([selected.url])
    capable = true
    expect(
      await owner.call('add_workspace_references', { workspaceId, urls: [added] })
    ).toMatchObject({
      error: false,
      body: {
        references: [
          { url: selected.url, selected: true },
          { url: concurrent.url, selected: false },
          { url: added, selected: false }
        ]
      }
    })
    expect(
      await owner.call('add_workspace_references', { workspaceId, urls: [added] })
    ).toMatchObject({
      error: false,
      body: { changes: [{ changed: false, reason: 'already_linked' }] }
    })
  } finally {
    await owner.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})

it('creates against the requested base with folder lineage and requires reference support before writing', async () => {
  vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  const parentWorkspaceId = 'folder:parent'
  const workspaceId = 'project-a::/fixture/review'
  const url = 'https://github.com/orca/test/pull/12'
  const params = {
    projectId: 'project-a',
    name: 'Review',
    baseRef: 'refs/remotes/origin/review',
    parentWorkspaceId,
    referenceUrls: [url]
  }
  let capable = false
  let creates = 0
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method, input, options) => {
    if (method === 'repo.show') {
      return reply('fixture', { repo: { id: 'project-a', kind: 'git' } })
    }
    if (method !== 'worktree.create') {
      throw new Error('Unexpected fixture operation')
    }
    const selected = options?.requestSelection?.paramsForStatus({
      runtimeId: 'fixture',
      capabilities: capable ? [WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY] : []
    })
    const request = WorktreeCreate.parse(selected ?? input)
    expect(request).toMatchObject({
      repo: 'id:project-a',
      baseBranch: 'refs/remotes/origin/review',
      parentWorkspace: 'folder:parent',
      linkedItems: [{ url }],
      setupDecision: 'skip',
      runHooks: false,
      activate: false
    })
    creates += 1
    return reply('fixture', {
      worktree: {
        id: workspaceId,
        parentWorktreeId: null,
        workspaceLineage: { parentWorkspaceKey: parentWorkspaceId }
      }
    })
  })
  const owner = await connect(runtime, 'owner')
  try {
    expect(await owner.call('create_workspace', params)).toMatchObject({
      error: true,
      body: { code: 'incompatible_runtime' }
    })
    expect(creates).toBe(0)
    capable = true
    expect(await owner.call('create_workspace', params)).toMatchObject({
      error: false,
      body: { workspace: { workspaceId, parentId: parentWorkspaceId } }
    })
    expect(creates).toBe(1)
  } finally {
    await owner.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})

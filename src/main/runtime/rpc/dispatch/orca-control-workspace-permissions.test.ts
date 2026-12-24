import './testing/unused-default-rpc-methods.test-fixture'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import type { RuntimeWorktreeRecord } from '../../../../shared/worktree/catalog/runtime-worktree-contracts'
import { OrcaRuntimeService } from '../../orca-runtime'
import { WORKTREE_CATALOG_METHODS } from '../methods/workspaces/worktree-catalog-methods'
import { WORKTREE_SET_METHOD } from '../methods/workspaces/worktree-set-method'
import {
  callPermissionTool,
  connectPermissionClient,
  loadPermissionMcp,
  startPermissionFixture
} from './testing/orca-control-mcp.test-fixture'

it('lets a user read and rename a workspace while refusing unapproved and bot cross-workspace writes', async () => {
  const runtime = new OrcaRuntimeService()
  const git = {
    path: '/synthetic/a',
    head: 'abc123',
    branch: 'refs/heads/feature',
    isBare: false,
    isMainWorktree: false
  }
  let record: RuntimeWorktreeRecord = {
    ...git,
    git,
    id: 'project-a::/synthetic/a',
    repoId: 'project-a',
    displayName: 'Original',
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    parentWorktreeId: null,
    childWorktreeIds: [],
    lineage: null
  }
  vi.spyOn(runtime, 'listManagedWorktrees').mockImplementation(async () => ({
    worktrees: [record],
    totalCount: 1,
    truncated: false
  }))
  vi.spyOn(runtime, 'updateManagedWorktreeMeta').mockImplementation(async (selector, changes) => {
    expect(selector).toBe(`id:${record.id}`)
    if (changes.displayName !== undefined) {
      record = { ...record, displayName: changes.displayName }
    }
    if (changes.isArchived !== undefined) {
      record = { ...record, isArchived: changes.isArchived }
    }
    return record
  })

  const host = await startPermissionFixture(runtime, [
    ...WORKTREE_CATALOG_METHODS,
    WORKTREE_SET_METHOD
  ])
  const { createOrcaControlMcp } = await loadPermissionMcp()
  const server = createOrcaControlMcp(host.runtimeClient(), 'owner')
  let botServer: McpServer | undefined
  try {
    const client = await connectPermissionClient(server)
    const catalog = (await client.listTools()).tools.map(({ name }) => name)
    expect(catalog).toContain('list_workspaces')
    expect(catalog).toContain('rename_workspace')
    expect(catalog).not.toContain('worktree.set')

    expect(await callPermissionTool(client, 'list_workspaces')).toMatchObject({
      workspaces: [{ workspaceId: record.id, name: 'Original' }]
    })
    expect(
      await callPermissionTool(client, 'rename_workspace', {
        workspaceId: record.id,
        name: 'Renamed'
      })
    ).toMatchObject({ workspaceId: record.id, name: 'Renamed' })

    const unsupported = { name: 'Forbidden', isArchived: true }
    await expect(
      client.callTool({
        name: 'rename_workspace',
        arguments: { workspaceId: record.id, ...unsupported }
      })
    ).resolves.toMatchObject({ isError: true })
    await expect(
      client.callTool({
        name: 'worktree.set',
        arguments: { worktree: `id:${record.id}`, ...unsupported }
      })
    ).resolves.toMatchObject({ isError: true })
    expect(record).toMatchObject({ displayName: 'Renamed', isArchived: false })

    vi.stubEnv('ORCA_AGENT_SESSION_ID', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(process.env.ORCA_BOT_TOOLS_TOKEN).toBeUndefined()
    botServer = createOrcaControlMcp(host.runtimeClient(), 'bot')
    const botClient = await connectPermissionClient(botServer)
    const botCatalog = (await botClient.listTools()).tools.map(({ name }) => name)
    expect(botCatalog).toContain('list_bot_work')
    for (const tool of [
      'list_workspaces',
      'rename_workspace',
      'update_workspace',
      'remove_workspace',
      'current_workspace',
      'show_workspace',
      'set_bot_model'
    ]) {
      expect(botCatalog, tool).not.toContain(tool)
    }
    for (const name of ['rename_workspace', 'update_workspace']) {
      await expect(
        botClient.callTool({
          name,
          arguments: { workspaceId: record.id, name: 'Other workspace write' }
        })
      ).resolves.toMatchObject({ isError: true })
    }
    expect(record).toMatchObject({ displayName: 'Renamed', isArchived: false })
  } finally {
    await botServer?.close()
    await server.close()
    await host.close()
  }
})

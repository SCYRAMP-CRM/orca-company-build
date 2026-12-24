import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { expect, it, vi } from 'vitest'
import { RuntimeClient } from '../../runtime/client'
import { registerProjectHostSetupMutationTools } from './project-host-setup-mutation-tools'

const capabilities = [
  'project-host-setup.v1',
  'project-host-setup.host-target.v1',
  'project-host-setup.selection-fence.v1'
]

it('refuses mismatched and stale setup selections before an approved exact-host mutation', async () => {
  vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  let selectedUpdatedAt = 7
  let approve = false
  let changeAfterApproval = false
  let available = capabilities
  const effects: { method: string; params: unknown }[] = []
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
    options?.requestSelection?.paramsForStatus({ runtimeId: 'host-a', capabilities: available })
    const result =
      method === 'status.get'
        ? { capabilities: available }
        : method === 'project.list'
          ? { projects: [{ id: 'project-a' }] }
          : method === 'projectHostSetup.list'
            ? {
                setups: [
                  {
                    id: 'setup-a',
                    projectId: 'project-a',
                    hostId: 'host-a',
                    updatedAt: selectedUpdatedAt
                  }
                ]
              }
            : (() => {
                effects.push({ method, params })
                return {
                  result: {
                    setup: {
                      id: 'setup-a',
                      projectId: 'project-a',
                      hostId: 'host-a',
                      updatedAt: selectedUpdatedAt
                    }
                  }
                }
              })()
    return { id: 'fixture', ok: true as const, _meta: { runtimeId: 'host-a' }, result }
  })
  const server = new McpServer({ name: 'project-setup-test', version: '1.0.0' })
  registerProjectHostSetupMutationTools(server, runtime, 'owner')
  const client = new Client(
    { name: 'project-setup-client', version: '1.0.0' },
    { capabilities: { elicitation: { form: {} } } }
  )
  client.setRequestHandler(ElicitRequestSchema, () => {
    if (!approve) {
      return { action: 'decline' }
    }
    if (changeAfterApproval) {
      selectedUpdatedAt = 8
    }
    return { action: 'accept', content: { decision: 'confirm' } }
  })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  const invoke = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args })
  const selection = {
    setupId: 'setup-a',
    projectId: 'project-a',
    hostId: 'host-a',
    expectedUpdatedAt: 7
  }
  try {
    available = capabilities.slice(0, 2)
    expect(
      (
        await invoke('update_project_host_setup', {
          ...selection,
          updates: { displayName: 'Changed' }
        })
      ).isError
    ).toBe(true)
    available = capabilities
    expect(
      (
        await invoke('update_project_host_setup', {
          ...selection,
          hostId: 'host-b',
          updates: { displayName: 'Changed' }
        })
      ).isError
    ).toBe(true)
    expect(
      (await invoke('remove_project_host_setup', { ...selection, expectedUpdatedAt: 6 })).isError
    ).toBe(true)
    expect(
      (
        await invoke('update_project_host_setup', {
          ...selection,
          updates: { displayName: 'Changed' }
        })
      ).isError
    ).toBe(true)
    expect(effects).toEqual([])

    approve = true
    changeAfterApproval = true
    expect((await invoke('remove_project_host_setup', selection)).isError).toBe(true)
    expect(effects).toEqual([])

    changeAfterApproval = false
    selectedUpdatedAt = 7
    expect(
      (
        await invoke('update_project_host_setup', {
          ...selection,
          updates: { displayName: 'Changed' }
        })
      ).isError
    ).not.toBe(true)
    expect((await invoke('remove_project_host_setup', selection)).isError).not.toBe(true)
    expect(effects).toEqual([
      {
        method: 'projectHostSetup.update',
        params: {
          setupId: 'setup-a',
          hostId: 'host-a',
          expectedProjectId: 'project-a',
          expectedUpdatedAt: 7,
          updates: { displayName: 'Changed' }
        }
      },
      {
        method: 'projectHostSetup.delete',
        params: {
          setupId: 'setup-a',
          hostId: 'host-a',
          expectedProjectId: 'project-a',
          expectedUpdatedAt: 7,
          force: false
        }
      }
    ])
  } finally {
    await client.close()
    await server.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})

it('requires human approval and an exact project and host before create, import and clone', async () => {
  vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  let approve = false
  const effects: string[] = []
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
    options?.requestSelection?.paramsForStatus({ runtimeId: 'host-a', capabilities })
    const result =
      method === 'status.get'
        ? { capabilities }
        : method === 'project.list'
          ? { projects: [{ id: 'project-a' }] }
          : (() => {
              effects.push(method)
              expect(params).toMatchObject({ projectId: 'project-a', hostId: 'host-a' })
              return {
                result: {
                  setup: { id: 'setup-a', projectId: 'project-a', hostId: 'host-a' }
                }
              }
            })()
    return { id: 'fixture', ok: true as const, _meta: { runtimeId: 'host-a' }, result }
  })
  const server = new McpServer({ name: 'project-setup-create', version: '1.0.0' })
  registerProjectHostSetupMutationTools(server, runtime, 'owner')
  const client = new Client(
    { name: 'project-setup-client', version: '1.0.0' },
    { capabilities: { elicitation: { form: {} } } }
  )
  client.setRequestHandler(ElicitRequestSchema, () =>
    approve ? { action: 'accept', content: { decision: 'confirm' } } : { action: 'decline' }
  )
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  const invoke = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args })
  const base = { projectId: 'project-a', hostId: 'host-a' }
  try {
    expect((await invoke('create_project_host_setup', base)).isError).toBe(true)
    expect(effects).toEqual([])
    approve = true
    expect(
      (await invoke('create_project_host_setup', { ...base, projectId: 'missing' })).isError
    ).toBe(true)
    expect(
      (await invoke('import_project_host_folder', { ...base, path: 'relative', kind: 'git' }))
        .isError
    ).toBe(true)
    expect(
      (
        await invoke('clone_project_host_setup', {
          ...base,
          url: 'file:///secret',
          destination: '/work/new'
        })
      ).isError
    ).toBe(true)
    expect(effects).toEqual([])
    expect((await invoke('create_project_host_setup', base)).isError).not.toBe(true)
    expect(
      (await invoke('import_project_host_folder', { ...base, path: '/work/existing', kind: 'git' }))
        .isError
    ).not.toBe(true)
    expect(
      (
        await invoke('clone_project_host_setup', {
          ...base,
          url: 'https://example.invalid/repo.git',
          destination: '/work/new'
        })
      ).isError
    ).not.toBe(true)
    expect(effects).toEqual([
      'projectHostSetup.create',
      'projectHostSetup.setupExistingFolder',
      'projectHostSetup.clone'
    ])
  } finally {
    await client.close()
    await server.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})

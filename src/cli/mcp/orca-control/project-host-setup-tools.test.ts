import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import { RuntimeClient } from '../../runtime/client'
import { registerProjectHostSetupTools } from './project-host-setup-tools'

it('projects exact owner-visible host setups without configuration internals', async () => {
  vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, null)
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method) => {
    expect(method).toBe('projectHostSetup.list')
    return {
      id: 'fixture',
      ok: true as const,
      _meta: { runtimeId: 'fixture-host' },
      result: {
        setups: [
          {
            id: 'setup-local',
            projectId: 'project-a',
            hostId: 'local',
            repoId: 'repo-a',
            path: 'C:/workspace/a',
            displayName: 'Project A',
            setupState: 'ready',
            setupMethod: 'legacy-repo',
            updatedAt: 1,
            gitUsername: 'private-user',
            sourceControlAi: { secretMarker: 'private-configuration' }
          },
          {
            id: 'setup-remote',
            projectId: 'project-a',
            hostId: 'remote',
            repoId: 'repo-b',
            path: '/workspace/a',
            displayName: 'Project A',
            setupState: 'not-set-up',
            setupMethod: 'cloned',
            updatedAt: 2
          }
        ]
      }
    }
  })
  const server = new McpServer({ name: 'project-host-setups', version: '1.0.0' })
  registerProjectHostSetupTools(server, runtime, 'owner')
  const client = new Client({ name: 'project-host-test', version: '1.0.0' })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  try {
    const response = await client.callTool({
      name: 'list_project_host_setups',
      arguments: { projectId: 'project-a', hostId: 'local', readyOnly: true }
    })
    expect(response.isError).not.toBe(true)
    if (!Array.isArray(response.content)) {
      throw new Error('Missing MCP content')
    }
    expect(response.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('"id":"setup-local"')
    })
    const serialized = JSON.stringify(response)
    expect(serialized).not.toContain('setup-remote')
    expect(serialized).not.toContain('private-user')
    expect(serialized).not.toContain('private-configuration')
    expect(call).toHaveBeenCalledTimes(1)
  } finally {
    await client.close()
    await server.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})

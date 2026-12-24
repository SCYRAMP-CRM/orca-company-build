import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import { RuntimeClient } from '../../runtime/client'
import { registerBundledSkillTools } from './bundled-skill-tools'

it('serves bundled guides by alias and requires readable host authorization for protected references', async () => {
  const runtime = new RuntimeClient()
  const call = vi.spyOn(runtime, 'call').mockRejectedValue(new Error('settings unavailable'))
  const server = new McpServer({ name: 'orca-control', version: '0.0.0' })
  registerBundledSkillTools(server, runtime)
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

  try {
    await server.connect(serverTransport)
    await client.connect(clientTransport)

    const alias = await client.callTool({
      name: 'get_skill_guide',
      arguments: { name: 'computer-use' }
    })
    expect(alias).toMatchObject({
      content: [{ text: expect.stringContaining('"name":"orca-computer-use"') }]
    })
    expect(call).not.toHaveBeenCalled()

    const guide = await client.callTool({
      name: 'get_skill_guide',
      arguments: { name: 'orca-cli' }
    })
    expect(JSON.stringify(guide)).not.toContain('## Artifacts')
    expect(guide).toMatchObject({
      content: [{ text: expect.not.stringContaining('"artifacts"') }]
    })
    const hidden = await client.callTool({
      name: 'get_skill_guide',
      arguments: { name: 'orca-cli', reference: 'references/artifacts.md' }
    })
    expect(hidden).toMatchObject({
      isError: true,
      content: [{ text: expect.stringContaining('turned off on this host') }]
    })
    call.mockResolvedValueOnce({
      id: 'test-request',
      ok: true,
      result: { settings: { artifactSharingEnabled: true } },
      _meta: { runtimeId: 'test-runtime' }
    })
    const enabled = await client.callTool({
      name: 'get_skill_guide',
      arguments: { name: 'orca-cli', reference: 'references/artifacts.md' }
    })
    expect(enabled).toMatchObject({
      content: [{ text: expect.stringContaining('# Orca artifacts') }]
    })
  } finally {
    await client.close()
    await server.close()
  }
})

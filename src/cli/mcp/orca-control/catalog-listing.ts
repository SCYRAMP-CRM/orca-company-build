// Prints every tool this build's MCP server offers each caller, for `out/mcp`.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { RuntimeClient } from '../../runtime/client'
import { createOrcaControlMcp } from './server'

async function toolNames(principal: 'owner' | 'bot'): Promise<string[]> {
  const server = createOrcaControlMcp(new RuntimeClient('unused', 1000, null, null), principal)
  const client = new Client({ name: 'catalog-listing', version: '1' })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  const { tools } = await client.listTools()
  await client.close()
  await server.close()
  return tools.map((tool) => tool.name).sort()
}

void (async () => {
  const listing = { owner: await toolNames('owner'), bot: await toolNames('bot') }
  process.stdout.write(`${JSON.stringify(listing, null, 2)}\n`)
})()

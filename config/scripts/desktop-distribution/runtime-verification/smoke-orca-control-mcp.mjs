import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

/** An empty profile must load the packaged entry and refuse tool discovery without a caller grant. */
export async function smokeOrcaControlMcp(command, args, cwd, userDataPath) {
  const client = new Client({ name: 'orca-control-packaging-smoke', version: '1' })
  const transport = new StdioClientTransport({
    command,
    args: [...args, 'mcp', 'control'],
    cwd,
    stderr: 'pipe',
    env: {
      NODE_PATH: '',
      ORCA_BACKGROUND_LAUNCH: '1',
      ORCA_USER_DATA_PATH: userDataPath,
      ORCA_STRUCTURED_SESSION: '1',
      ORCA_CONTROL_EXPECTED_PRINCIPAL: 'owner',
      ORCA_AGENT_SESSION_ID: 'orca-control-packaging-smoke'
    }
  })
  let stderr = ''
  transport.stderr?.on('data', (chunk) => {
    stderr += chunk.toString()
  })
  const options = { timeout: 60_000 }
  let discovered = false
  try {
    await client.connect(transport, options)
    await client.listTools({}, options)
    discovered = true
  } catch {
    // Refusal is the expected result for a process without a live launch grant.
  } finally {
    await client.close().catch(() => {})
  }
  assert.equal(discovered, false, 'Orca Control disclosed tools without a caller grant')
  assert.match(stderr, /requires a live, authorized caller grant/)
}

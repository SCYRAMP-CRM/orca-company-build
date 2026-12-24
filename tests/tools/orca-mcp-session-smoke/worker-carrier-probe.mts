import assert from 'node:assert/strict'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { TurnContext } from './session.mjs'
import { until } from './workflows.mjs'

export type Scope = {
  profile: string
  executable: string
  entry?: string
  sessionId: string
  terminalHandle: string
  botName: string
}

function controlClient(scope: Scope, principal: 'bot' | 'owner', locator?: string) {
  const client = new Client({ name: 'orca-mcp-bot-worker-smoke', version: '1' })
  const transport = new StdioClientTransport({
    command: scope.executable,
    args: [...(scope.entry ? [scope.entry] : []), 'mcp', 'control'],
    stderr: 'pipe',
    env: {
      ORCA_BACKGROUND_LAUNCH: '1',
      ORCA_USER_DATA_PATH: scope.profile,
      ORCA_STRUCTURED_SESSION: '1',
      ORCA_AGENT_SESSION_ID: scope.sessionId,
      ORCA_TERMINAL_HANDLE: scope.terminalHandle,
      ORCA_CONTROL_EXPECTED_PRINCIPAL: principal,
      ...(locator ? { ORCA_CONTROL_CALLER_FILE: locator } : {})
    }
  })
  return { client, transport }
}

async function assertAdmissionDenied(
  scope: Scope,
  principal: 'bot' | 'owner',
  diagnostic: string,
  locator?: string
) {
  const { client, transport } = controlClient(scope, principal, locator)
  let stderr = ''
  transport.stderr?.on('data', (chunk) => {
    stderr += String(chunk)
  })
  try {
    await assert.rejects(client.connect(transport, { timeout: 10_000 }))
    assert(stderr.includes(diagnostic), 'Expected a specific caller admission denial')
  } finally {
    await client.close().catch(() => {})
  }
}

function revokedGrant(error: unknown): boolean {
  return (
    error instanceof McpError &&
    error.code === -32000 &&
    /caller authorization expired/i.test(error.message)
  )
}

export async function carrierLocators(profile: string): Promise<string[]> {
  try {
    return (await readdir(join(profile, 'orca-control-callers'), { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isFile() && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(entry.name)
      )
      .map((entry) => entry.name)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return []
    }
    throw error
  }
}

async function deniedOwnerRead(client: Client): Promise<boolean> {
  const denied =
    /\b(?:not found|not (?:registered|supported)|forbidden|permission denied|unauthorized)\b/i
  try {
    const result = await client.callTool({ name: 'get_app_settings', arguments: {} }, undefined, {
      timeout: 10_000
    })
    return result.isError === true && denied.test(JSON.stringify(result.content))
  } catch (error) {
    return (
      error instanceof McpError &&
      (error.code === ErrorCode.InvalidParams || error.code === ErrorCode.MethodNotFound) &&
      denied.test(error.message)
    )
  }
}

export async function proveScopedCall(
  phase: 'fresh' | 'resumed',
  scope: Scope,
  previousCarriers: Set<string>,
  providerCatalog: string[],
  { record }: TurnContext,
  stopProvider?: () => Promise<void>
) {
  const candidates = (await carrierLocators(scope.profile)).filter(
    (name) => !previousCarriers.has(name)
  )
  assert(candidates.length > 0, 'The structured worker did not publish a new protected carrier')
  for (const locator of candidates) {
    const { client, transport } = controlClient(scope, 'bot', locator)
    transport.stderr?.resume()
    try {
      try {
        await client.connect(transport, { timeout: 10_000 })
      } catch {
        continue
      }

      const listed = await client.listTools({}, { timeout: 10_000 })
      const names = listed.tools.map(({ name }) => name).sort()
      assert.equal(listed.nextCursor, undefined, 'Expected one complete built-in catalog page')
      assert.deepEqual(
        names,
        [...providerCatalog].sort(),
        'Packaged MCP catalog must match the live worker'
      )
      assert(!names.includes('get_app_settings'), 'The bot can discover owner app settings')
      assert(await deniedOwnerRead(client), 'The bot could call the owner settings tool')
      const ownWork = await client.callTool({ name: 'list_bot_work', arguments: {} }, undefined, {
        timeout: 10_000
      })
      assert(!ownWork.isError, 'The scoped worker could not read its own work')
      const content = Array.isArray(ownWork.content) ? ownWork.content[0] : undefined
      assert(content?.type === 'text' && typeof content.text === 'string')
      assert.equal(JSON.parse(content.text).botName, scope.botName)

      if (process.platform !== 'win32') {
        const directory = join(scope.profile, 'orca-control-callers')
        assert.equal((await stat(directory)).mode & 0o777, 0o700)
        assert.equal((await stat(join(directory, locator))).mode & 0o777, 0o600)
      }
      await assertAdmissionDenied(scope, 'bot', 'requires a live, authorized caller grant')
      await assertAdmissionDenied(
        scope,
        'owner',
        'caller grant does not match this launch',
        locator
      )
      if (stopProvider) {
        await stopProvider()
        await assert.rejects(client.listTools({}, { timeout: 10_000 }), revokedGrant)
        await assert.rejects(
          client.callTool({ name: 'get_app_settings', arguments: {} }, undefined, {
            timeout: 10_000
          }),
          revokedGrant
        )
        await until(
          'caller carrier removal',
          () => carrierLocators(scope.profile),
          (names) => !names.includes(locator)
        )
      }
      await record({
        event: 'bot-worker-owner-read-denied',
        phase,
        sessionId: scope.sessionId,
        tool: 'get_app_settings',
        catalogMatched: true,
        scopedTool: 'list_bot_work',
        unauthenticatedDenied: true,
        newProtectedCarrier: true,
        ...(process.platform !== 'win32' ? { posixFileModesVerified: true } : {}),
        mismatchedPrincipalDenied: true,
        ...(stopProvider ? { revokedGrantDenied: true, carrierRemoved: true } : {})
      })
      return
    } finally {
      await client.close().catch(() => {})
    }
  }
  throw new Error('The packaged server refused every new carrier for the expected worker identity')
}

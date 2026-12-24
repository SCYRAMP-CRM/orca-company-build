import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, vi } from 'vitest'
import type { RuntimeRpcSuccess } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { RpcAnyMethodDeclaration } from '../../core'
import { OrcaRuntimeRpcServer } from '../../server/runtime-rpc'

type PermissionRuntimeClient = {
  call(method: string, params?: unknown): Promise<RuntimeRpcSuccess<unknown>>
}

export async function loadPermissionMcp(): Promise<{
  createOrcaControlMcp(client: PermissionRuntimeClient, principal: 'owner' | 'bot'): McpServer
  runOrcaControlMcp(): Promise<void>
}> {
  // Keep the CLI entry point outside the composite Node project.
  const serverModule = '../../../../../cli/mcp/orca-control/server'
  return await import(serverModule)
}

export async function startPermissionFixture(
  runtime: OrcaRuntimeService,
  methods: readonly RpcAnyMethodDeclaration[]
) {
  const clientModule = '../../../../../cli/runtime/client'
  const {
    RuntimeClient
  }: {
    RuntimeClient: new (
      userDataPath: string,
      timeoutMs: number,
      pairing: null,
      environment: null
    ) => PermissionRuntimeClient
  } = await import(clientModule)
  for (const name of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_AGENT_SESSION_TOOL_TOKEN',
    'ORCA_BOT_TOOLS_TOKEN',
    'ORCA_STRUCTURED_SESSION',
    'ORCA_TERMINAL_HANDLE',
    'ORCA_RUNTIME_SOURCE_ID',
    'ORCA_RUNTIME_SOURCE_INCARNATION',
    'ORCA_RUNTIME_SOURCE_PROFILE_PATH',
    'ORCA_ENVIRONMENT',
    'ORCA_PAIRING_CODE',
    'ORCA_REMOTE_PAIRING'
  ]) {
    vi.stubEnv(name, undefined)
  }
  const userDataPath = await mkdtemp(join(tmpdir(), 'orca-mcp-permissions-'))
  vi.stubEnv('ORCA_USER_DATA_PATH', userDataPath)
  const host = new OrcaRuntimeRpcServer({ runtime, methods, userDataPath, enableWebSocket: false })
  try {
    await host.start()
  } catch (error) {
    try {
      await host.stop()
    } finally {
      await rm(userDataPath, { recursive: true, force: true })
      vi.unstubAllEnvs()
    }
    throw error
  }
  return {
    userDataPath,
    runtimeClient: () => new RuntimeClient(userDataPath, 5_000, null, null),
    async close() {
      try {
        await host.stop()
      } finally {
        await rm(userDataPath, { recursive: true, force: true })
        vi.unstubAllEnvs()
      }
    }
  }
}

export async function connectPermissionClient(server: McpServer): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'permission-fixture', version: '1.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return client
}

export async function callPermissionTool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
  denied = false
): Promise<unknown> {
  const result = await client.callTool({ name, arguments: args })
  expect(result.isError ?? false, name).toBe(denied)
  const content = result.content
  if (!Array.isArray(content) || content[0]?.type !== 'text') {
    throw new Error(`${name} returned no text result`)
  }
  const text: unknown = content[0].text
  if (typeof text !== 'string') {
    throw new Error(`${name} returned invalid text`)
  }
  const decoded: unknown = JSON.parse(text)
  return decoded
}

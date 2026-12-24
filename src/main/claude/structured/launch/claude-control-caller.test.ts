import '../../../runtime/rpc/dispatch/testing/unused-default-rpc-methods.test-fixture'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import {
  ORCA_CONTROL_CALLER_FILE_ENV,
  readOrcaControlCallerFile
} from '../../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { claudeProviderHandle } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import * as appEnvironment from '../../../../shared/app-lifecycle/app-environment'
import { ORCAD_CLI_ENTRY_FILENAME } from '../../../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import { sessionMcpLaunchTools } from '../../../mcp-servers/session-mcp-launch'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { createClaudeStructuredLaunchResolver } from '../../../runtime/agent-session/launch/structured-agent-launch-composition.test-support'
import { OrcaRuntimeService } from '../../../runtime/orca-runtime'
import {
  loadPermissionMcp,
  startPermissionFixture
} from '../../../runtime/rpc/dispatch/testing/orca-control-mcp.test-fixture'
import { STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS } from '../../../runtime/rpc/methods/structured-sessions/identity/structured-agent-session-tool-caller'
import type { ClaudeStreamJsonConnection } from '../../claude-stream-json-connection'
import { ClaudeStructuredSessionAdapter } from '../claude-structured-session-adapter'

const stdio = vi.hoisted(() => vi.fn<() => InMemoryTransport>())
vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: function () {
    return stdio()
  }
}))

it('binds Claude discovery to the owner or bot across fresh and resumed launches', async () => {
  const host = await startPermissionFixture(
    new OrcaRuntimeService(),
    STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS
  )
  const root = process.env.ORCA_USER_DATA_PATH!
  const entry = join(root, ORCAD_CLI_ENTRY_FILENAME)
  const locator = ORCA_CONTROL_CALLER_FILE_ENV
  const applyEnv = (env: NodeJS.ProcessEnv) => {
    for (const [key, value] of Object.entries(env)) {
      vi.stubEnv(key, value)
    }
  }
  try {
    await mkdir(dirname(entry), { recursive: true })
    await writeFile(entry, '')
    vi.spyOn(appEnvironment, 'hasAppEnvironment').mockReturnValue(true)
    vi.spyOn(appEnvironment, 'getAppEnvironment').mockReturnValue({
      getPath: () => root,
      getAppPath: () => root,
      getVersion: () => '0.0.0-test',
      getCliLauncherPath: () => process.execPath,
      isPackaged: () => false,
      getAppMetrics: () => [],
      onWillQuit: () => {},
      exit: () => {}
    })
    vi.stubEnv('ORCA_CONTROL_MCP', '1')
    const { runOrcaControlMcp } = await loadPermissionMcp()
    for (const principal of ['owner', 'bot'] as const) {
      const sessionId =
        principal === 'owner'
          ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
          : 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      const bot = principal === 'bot' ? makeTestBot({ chatSessionId: sessionId }) : null
      const cwd = join(root, principal)
      await mkdir(cwd)
      let record = agentSessionRecordFixture({
        sessionId,
        accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: cwd }
      })
      const identity = {
        sessionId,
        workspaceId: record.location.workspaceId,
        hostId: 'local',
        agent: 'claude'
      }
      const handle = claudeProviderHandle('c7ab73a3-153a-4150-a6c4-01c6545a7891', null)
      let mcpEnv: NodeJS.ProcessEnv = {}
      const resolveLaunch = createClaudeStructuredLaunchResolver({
        store: { getRecord: () => record, pinLaunchDirectory: async () => record },
        resolveWorkspacePath: async () => cwd,
        resolveCommand: async () => ({ command: 'claude', prefixArgs: [] }),
        resolveLaunchArgs: () => [],
        resolveAuthPolicy: () => ({ account: 'system' }),
        hasTranscript: async () => true,
        resolveToolServers: (current) =>
          sessionMcpLaunchTools(bot, current, cwd, { hostFolder: join(root, 'mcp') }).then(
            ({ tools }) => tools
          )
      })
      const adapter = new ClaudeStructuredSessionAdapter({
        resolveLaunch,
        readProcessStartTime: async () => 1,
        openConnection: async (launch) => {
          const config = launch.options.mcpServers?.['orca-control']
          if (config?.type !== 'stdio' || !config.env) {
            throw new Error('Claude launch lacked the built-in stdio server')
          }
          mcpEnv = config.env
          expect(launch.options.permissionMode).toBe('default')
          expect(launch.relayChatKey).toBeUndefined()
          expect(launch.options.resume).toBe(record.providerHandleChain[0]?.handle.nativeId)
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: This adapter fixture exercises process ownership only.
          return {
            pid: 1,
            closed: false,
            exitVerdict: { root: 'live', tree: 'live' },
            close: async () => true
          } as ClaudeStreamJsonConnection
        }
      })
      const acquire = (providerHandle: typeof handle | null) =>
        adapter.acquire({
          identity: { ...identity, providerHandle },
          fence: 1,
          spawnToken: 'disposable-claude'
        })

      let previousLocator: string | undefined
      try {
        for (const resume of [false, true]) {
          if (resume) {
            record = {
              ...record,
              providerHandleChain: [
                {
                  handle,
                  linkId: 'claude-fixture',
                  origin: 'created',
                  mintedAtFence: 1,
                  observedAt: 0
                }
              ]
            }
          }
          await acquire(resume ? handle : null)
          const token = await readOrcaControlCallerFile(mcpEnv)
          expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
          expect(mcpEnv[locator]).not.toBe(previousLocator)
          previousLocator = mcpEnv[locator]
          expect(mcpEnv.ORCA_AGENT_SESSION_TOOL_TOKEN).toBeUndefined()
          expect(mcpEnv.ORCA_BOT_TOOLS_TOKEN).toBeUndefined()
          applyEnv({ ...mcpEnv, [locator]: undefined })
          await expect(runOrcaControlMcp()).rejects.toThrow(
            'requires a live, authorized caller grant'
          )
          applyEnv({ ...mcpEnv, ORCA_AGENT_SESSION_ID: 'other-claude-chat' })
          await expect(runOrcaControlMcp()).rejects.toThrow('does not match this launch')

          applyEnv(mcpEnv)
          const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
          stdio.mockReturnValueOnce(serverSide)
          const client = new Client({ name: 'claude-caller-fixture', version: '1.0.0' })
          try {
            await runOrcaControlMcp()
            await client.connect(clientSide)
            const names = (await client.listTools()).tools.map(({ name }) => name)
            expect(names.includes('get_app_settings')).toBe(principal === 'owner')
            expect(names.includes('list_bot_connected_services')).toBe(principal === 'bot')
            expect(await adapter.releaseAcquisition({ sessionId })).toBe(true)
            await expect(client.listTools()).rejects.toMatchObject({ code: -32000 })
            await expect.poll(() => readOrcaControlCallerFile(mcpEnv)).toBeNull()
          } finally {
            await clientSide.close()
          }
        }
        await writeFile(
          join(cwd, '.claude.json'),
          '{"mcpServers":{"orca-control":{"command":"user-control"}}}'
        )
        const shadowed = await resolveLaunch({ identity: { ...identity, providerHandle: handle } })
        expect(shadowed.options.mcpServers?.['orca-control']).toBeUndefined()
      } finally {
        await adapter.releaseAcquisition({ sessionId })
      }
    }
  } finally {
    botToolRelay.close()
    await host.close()
    vi.restoreAllMocks()
  }
})

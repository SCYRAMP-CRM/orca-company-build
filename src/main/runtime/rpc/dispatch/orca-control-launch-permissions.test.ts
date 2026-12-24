import './testing/unused-default-rpc-methods.test-fixture'
import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV } from '../../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import * as appEnvironment from '../../../../shared/app-lifecycle/app-environment'
import {
  ORCA_CONTROL_CALLER_FILE_ENV,
  orcaControlCallerFilePath,
  readOrcaControlCallerFile
} from '../../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { writeNewOwnerOnlyFile } from '../../../../shared/secure-storage/secure-file-exclusive-write'
import { ORCAD_CLI_ENTRY_FILENAME } from '../../../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { codexBotToolsThreadConfig } from '../../../bots/bot-tools-codex'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import { codexControlCallerThreadConfig } from '../../../codex/structured/launch/codex-control-caller'
import { isFirstPartyOrcaControlServer } from '../../../mcp-servers/orca-control-server'
import { sessionMcpLaunchTools } from '../../../mcp-servers/session-mcp-launch'
import { setStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod } from '../core'
import { STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS } from '../methods/structured-sessions/identity/structured-agent-session-tool-caller'
import { WORKTREE_SET_METHOD } from '../methods/workspaces/worktree-set-method'
import {
  callPermissionTool,
  loadPermissionMcp,
  startPermissionFixture
} from './testing/orca-control-mcp.test-fixture'

const takeStdioTransport = vi.hoisted(() => vi.fn<() => InMemoryTransport>())
vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: function () {
    return takeStdioTransport()
  }
}))

it('authenticates the Codex launch identity before exposing MCP discovery or tools', async () => {
  const runtime = new OrcaRuntimeService()
  const ownerSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const botSession = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const bot = makeTestBot({
    id: 'mcp-test-launch',
    folderWorkspaceId: 'bot-launch-home',
    chatSessionId: botSession
  })
  const ownerWorkspace = folderWorkspaceKey('owner-launch-home')
  const botWorkspace = folderWorkspaceKey(bot.folderWorkspaceId)
  const ownerRecord = agentSessionRecordFixture({
    sessionId: ownerSession,
    provider: 'codex',
    location: { workspaceId: ownerWorkspace }
  })
  const botRecord = agentSessionRecordFixture({
    sessionId: botSession,
    provider: 'codex',
    location: { workspaceId: botWorkspace }
  })
  const records = new Map([
    [ownerSession, ownerRecord],
    [botSession, botRecord]
  ])
  const views = new Map(
    [...records].map(([id, record]) => [id, agentSessionConversationView(record)])
  )
  setStructuredAgentSessionHost(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The fixture supplies only persisted session state to caller admission.
    {
      deps: {
        store: {
          getConversation: (id: string) => views.get(id) ?? null,
          getRecord: (id: string) => records.get(id) ?? null,
          listConversations: () => [...views.values()],
          getVisibleSessionTabIndex: () => ({ present: false, sessionIds: [] }),
          requireWritableRecord: (id: string) => records.get(id)
        }
      }
    } as never
  )
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime.bots, 'enabled').mockReturnValue(true)
  vi.spyOn(runtime.bots, 'assertEnabled').mockReturnValue(undefined)
  vi.spyOn(runtime.bots, 'list').mockReturnValue([bot])
  let workspaceName = 'Synthetic workspace'
  vi.spyOn(runtime, 'updateManagedWorktreeMeta').mockImplementation(async (selector, updates) => {
    expect(selector).toBe(`id:${ownerWorkspace}`)
    workspaceName = updates.displayName ?? workspaceName
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The rename tool reads only the identity and label of the stored fixture.
    return { id: ownerWorkspace, displayName: workspaceName } as never
  })
  let reads = 0
  const host = await startPermissionFixture(runtime, [
    ...STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS,
    WORKTREE_SET_METHOD,
    defineMethod({
      name: 'status.get',
      params: null,
      permission: 'workspace',
      share: 'not-shared',
      handler: () => {
        reads++
        return { appVersion: '0.0.0-test', hostPlatform: 'win32', graphStatus: 'ready' }
      }
    })
  ])
  const release: (() => void | Promise<void>)[] = []
  try {
    const { runOrcaControlMcp } = await loadPermissionMcp()
    const root = host.userDataPath
    const cliEntry = join(root, ORCAD_CLI_ENTRY_FILENAME)
    await mkdir(dirname(cliEntry), { recursive: true })
    await writeFile(cliEntry, '')
    vi.spyOn(appEnvironment, 'hasAppEnvironment').mockReturnValue(true)
    vi.spyOn(appEnvironment, 'getAppEnvironment').mockReturnValue({
      getPath: () => root,
      getAppPath: () => root,
      getCliLauncherPath: () => join(root, 'synthetic-orca-launcher'),
      getVersion: () => '0.0.0-test',
      isPackaged: () => false,
      getAppMetrics: () => [],
      onWillQuit: () => {},
      exit: () => {}
    })
    vi.stubEnv('ORCA_CONTROL_MCP', '1')
    const hostFolder = join(root, 'host-mcp')
    const launch = async (record: typeof ownerRecord, botChat: boolean) => {
      const folder = join(root, record.sessionId)
      await mkdir(folder, { recursive: true })
      const { tools } = await sessionMcpLaunchTools(botChat ? bot : null, record, folder, {
        hostFolder
      })
      const entry = tools.servers.find(isFirstPartyOrcaControlServer)
      if (!entry || !('command' in entry) || !entry.env) {
        throw new Error('The Codex session lacks the private Orca Control command')
      }
      const entryEnv = entry.env
      const threadConfig = codexBotToolsThreadConfig(tools, new Set())
      const live = new AbortController()
      release.push(() => live.abort())
      const parseEnv = (config: Readonly<Record<string, unknown>> | undefined) =>
        z.record(z.string(), z.string()).parse(config?.['mcp_servers.orca-control.env'])
      const env = parseEnv(
        await codexControlCallerThreadConfig(
          {
            threadConfig,
            orcaControl: { server: entry, botId: tools.botId },
            env: tools.env,
            commandEnv: tools.commandEnv
          },
          record.sessionId,
          live.signal
        )
      )
      const token = await readOrcaControlCallerFile(env)
      if (!token) {
        throw new Error('The Codex MCP launch did not produce a readable private grant')
      }
      const envWith = async (token: string) => {
        const name = randomUUID()
        const path = orcaControlCallerFilePath(root, name)
        if (!path || !(await writeNewOwnerOnlyFile(path, token, () => true))) {
          throw new Error('The fixture could not create a protected caller grant')
        }
        release.push(() => rm(path, { force: true }))
        return { ...entryEnv, [ORCA_CONTROL_CALLER_FILE_ENV]: name }
      }
      return { token, envWith, env, revoke: () => live.abort() }
    }
    const botLaunch = await launch(botRecord, true)
    const ownerLaunch = await launch(ownerRecord, false)
    const endedLaunch = await launch({ ...botRecord, sessionId: randomUUID() }, true)
    const endedEnv = await endedLaunch.envWith(endedLaunch.token)
    endedLaunch.revoke()
    const botEnv = botLaunch.env
    const ownerEnv = ownerLaunch.env
    const launchKeys = new Set([...Object.keys(botEnv), ...Object.keys(ownerEnv)])
    const applyEnv = (env: NodeJS.ProcessEnv) => {
      for (const key of launchKeys) {
        vi.stubEnv(key, env[key])
      }
    }
    const verifyCatalog = async (
      env: NodeJS.ProcessEnv,
      verify: (client: Client) => Promise<void>
    ) => {
      applyEnv(env)
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
      takeStdioTransport.mockReturnValueOnce(serverSide)
      const client = new Client({ name: 'launch-permission-fixture', version: '1.0.0' })
      try {
        await runOrcaControlMcp()
        await client.connect(clientSide)
        await verify(client)
      } finally {
        await clientSide.close()
      }
    }
    const locator = ORCA_CONTROL_CALLER_FILE_ENV
    expect(botEnv[locator]).toBeTruthy()
    expect(ownerEnv[locator]).toBeTruthy()
    expect(botEnv[ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]).toBe('bot')
    expect(ownerEnv[ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]).toBe('owner')
    expect(botEnv.ORCA_AGENT_SESSION_TOOL_TOKEN).toBeUndefined()
    expect(ownerEnv.ORCA_AGENT_SESSION_TOOL_TOKEN).toBeUndefined()
    expect(botEnv.ORCA_BOT_TOOLS_TOKEN).toBeUndefined()
    for (const denied of [
      { ...botEnv, [locator]: undefined },
      { ...ownerEnv, [locator]: undefined },
      await botLaunch.envWith('A'.repeat(43)),
      endedEnv,
      { ...botEnv, [ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]: 'owner' },
      await botLaunch.envWith(ownerLaunch.token),
      await ownerLaunch.envWith(botLaunch.token)
    ]) {
      applyEnv(denied)
      await expect(runOrcaControlMcp()).rejects.toThrow()
      expect(takeStdioTransport).not.toHaveBeenCalled()
    }
    expect(reads).toBe(0)
    await verifyCatalog(botEnv, async (client) => {
      const names = (await client.listTools()).tools.map(({ name }) => name)
      expect(names).toContain('list_bot_connected_services')
      expect(names).toContain('list_bot_work')
      for (const name of [
        'get_app_settings',
        'rename_workspace',
        'update_workspace',
        'remove_workspace',
        'set_bot_model'
      ]) {
        expect(names, name).not.toContain(name)
      }
      for (const name of ['rename_workspace', 'update_workspace']) {
        await expect(
          client.callTool({
            name,
            arguments: { workspaceId: ownerWorkspace, name: 'Denied bot rename' }
          })
        ).resolves.toMatchObject({ isError: true })
      }
    })
    expect(workspaceName).toBe('Synthetic workspace')
    expect(reads).toBe(0)
    await verifyCatalog(ownerEnv, async (client) => {
      const names = (await client.listTools()).tools.map(({ name }) => name)
      expect(names).toContain('get_app_settings')
      expect(names).not.toContain('list_bot_connected_services')
      expect(await callPermissionTool(client, 'status')).toMatchObject({ version: '0.0.0-test' })
      expect(
        await callPermissionTool(client, 'rename_workspace', {
          workspaceId: ownerWorkspace,
          name: 'Authorized rename'
        })
      ).toMatchObject({ name: 'Authorized rename' })
      ownerLaunch.revoke()
      await expect(client.listTools()).rejects.toMatchObject({ code: -32000 })
      await expect(
        client.callTool({
          name: 'rename_workspace',
          arguments: { workspaceId: ownerWorkspace, name: 'Denied revoked rename' }
        })
      ).rejects.toMatchObject({ code: -32000 })
    })
    expect(workspaceName).toBe('Authorized rename')
    expect(reads).toBe(1)
  } finally {
    await Promise.allSettled(release.map(async (withdraw) => withdraw()))
    botToolRelay.close()
    setStructuredAgentSessionHost(null)
    await host.close()
    vi.restoreAllMocks()
  }
})

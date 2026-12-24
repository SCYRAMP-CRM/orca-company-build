import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { assert, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { readOrcaControlCallerFile } from '../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { ORCAD_CLI_ENTRY_FILENAME } from '../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { loadWindowsSecurity } from '../../shared/secure-storage/windows-security-addon'
import { codexBotToolsThreadConfig } from '../bots/bot-tools-codex'
import { claudeControlCallerOptions } from '../claude/structured/launch/claude-control-caller'
import { codexControlCallerThreadConfig } from '../codex/structured/launch/codex-control-caller'
import { withCodexReadOnlyMcpOff } from '../codex/structured/prompts/codex-structured-read-only'
import { sharedToolProcessCaller } from '../runtime/agent-session/environment/shared-tool-process-callers'
import { lookAroundCaller } from './look-around-caller-grants'
import { issueOrcaControlCallerGrant, lookAroundControlServer } from './orca-control-server'
import { SessionMcpTools } from './session-mcp-tools'

const canProtectFiles = process.platform !== 'win32' || !('error' in loadWindowsSecurity())

it.skipIf(!canProtectFiles)(
  'publishes only the restricted authority to each provider launch',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'look-around-carrier-'))
    const sessionId = 'scheduled-test-look'
    const botId = 'look-bot'
    const codexLive = new AbortController()
    let withdrawClaude: (() => void) | undefined
    let runLive = true
    try {
      installFakeAppEnvironment({
        getPath: () => root,
        getAppPath: () => root,
        getCliLauncherPath: () => join(root, 'synthetic-orca-launcher')
      })
      const entry = join(root, ORCAD_CLI_ENTRY_FILENAME)
      await mkdir(dirname(entry), { recursive: true })
      await writeFile(entry, '')
      const server = await lookAroundControlServer(sessionId, botId, () => runLive)
      assert(server && 'command' in server && server.env)
      expect(
        issueOrcaControlCallerGrant(server, { sessionId, botId: 'foreign-bot' }, {})
      ).toBeNull()
      expect(issueOrcaControlCallerGrant({ ...server }, { sessionId, botId }, {})).toBeNull()
      const control = { server, botId }
      const tools = SessionMcpTools.forLookAround(server, botId)
      expect(tools.servers.map((entry) => entry.name)).toEqual(['orca-look-around'])
      expect(tools.env).toEqual({})
      expect(tools.commandEnv).toEqual({})
      const configKey = 'mcp_servers.orca-look-around'
      const threads = await withCodexReadOnlyMcpOff(
        {
          request: async () => ({
            config: { mcp_servers: { external: { command: 'fixture' } } },
            origins: {}
          })
        },
        {
          cwd: root,
          threadConfig: codexBotToolsThreadConfig(tools, new Set()),
          readOnly: 'look-around'
        }
      )
      const codex = await codexControlCallerThreadConfig(
        { threadConfig: threads.threadConfig, orcaControl: control, env: {}, commandEnv: {} },
        sessionId,
        codexLive.signal
      )
      expect(codex?.['mcp_servers.external.enabled']).toBe(false)
      const codexEnvironment = codex?.[`${configKey}.env`]
      assert(codexEnvironment && typeof codexEnvironment === 'object')
      const codexEnv = Object.fromEntries(
        Object.entries(codexEnvironment).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
      )
      expect(codexEnv[ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]).toBe('look-around')
      const codexToken = await readOrcaControlCallerFile(codexEnv)
      assert(codexToken)
      expect(sharedToolProcessCaller(codexToken)).toBeNull()
      expect(lookAroundCaller(codexToken, sessionId)).toEqual({ sessionId, botId })
      const claude = await claudeControlCallerOptions(
        {
          mcpServers: { [server.name]: { type: 'stdio', command: server.command, env: server.env } }
        },
        { ...control, callerEnv: {} },
        sessionId
      )
      withdrawClaude = claude.withdraw
      const claudeServer = claude.options.mcpServers?.[server.name]
      assert(claudeServer?.type === 'stdio' && claudeServer.env)
      const claudeToken = await readOrcaControlCallerFile(claudeServer.env)
      assert(claudeToken)
      expect(lookAroundCaller(codexToken, sessionId)).toBeUndefined()
      expect(lookAroundCaller(claudeToken, sessionId)).toEqual({ sessionId, botId })
      codexLive.abort()
      expect(lookAroundCaller(claudeToken, sessionId)).toEqual({ sessionId, botId })
      runLive = false
      expect(lookAroundCaller(claudeToken, sessionId)).toBeUndefined()
    } finally {
      codexLive.abort()
      withdrawClaude?.()
      await rm(root, { recursive: true, force: true })
    }
  }
)

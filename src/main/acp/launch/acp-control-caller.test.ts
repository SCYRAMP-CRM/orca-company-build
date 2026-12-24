import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { readOrcaControlCallerFile } from '../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { loadWindowsSecurity } from '../../../shared/secure-storage/windows-security-addon'
import { acpLaunchServers } from '../../bots/bot-tools-acp'
import { botToolRelay } from '../../bots/tool-relay/bot-tool-relay'
import { orcaControlWslServer } from '../../mcp-servers/orca-control-server'
import { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import { sharedToolProcessCaller } from '../../runtime/agent-session/environment/shared-tool-process-callers'
import { McpServerSchema, type McpServer } from '../generated/acp-protocol.generated'
import { isStdioMcpServer } from './acp-mcp-server'
import { setupAcpSession } from '../protocol/acp-session-setup'
import { openAcpSessionWithMcp } from './acp-control-caller'

const canProtect = process.platform !== 'win32' || !('error' in loadWindowsSecurity())

it.skipIf(!canProtect).each(['owner', 'bot'] as const)(
  'binds ACP new and resumed %s sessions to a live caller',
  async (principal) => {
    const profile = await mkdtemp(join(tmpdir(), 'orca-acp-control-'))
    const botId = principal === 'bot' ? 'fixture-bot' : null
    const identity = 'orca-chat'
    const first = new AbortController()
    const resumed = new AbortController()
    const refused = new AbortController()
    const child = { sessionId: identity, connection: {}, withdrawControlCaller: () => {} }
    try {
      installFakeAppEnvironment({ getPath: () => profile })
      const server = await orcaControlWslServer('managed-orca', identity, principal)
      assert(server)
      const configured: McpServer = { name: 'custom', command: 'local', args: [], env: [] }
      const tools = await SessionMcpTools.for(
        botToolRelay,
        { bot: botId ? { botId, folder: profile } : null, agent: 'opencode' },
        { host: { folder: profile, servers: [server] } }
      )
      const plan = await acpLaunchServers(tools, [configured], false, true)
      assert(plan.bindControlMcp)
      const bind = plan.bindControlMcp
      expect(await bind('wrong-chat', tools.env, refused.signal)).toEqual([configured])
      if (botId) {
        expect(await bind(identity, {}, refused.signal)).toEqual([configured])
      }
      const open = async (live: AbortController, sessionId?: string) => {
        const requests: string[] = []
        let childEnv: Record<string, string> = {}
        let wire: McpServer[] = []
        await openAcpSessionWithMcp(
          { ...plan, env: tools.env },
          child,
          profile,
          live.signal,
          () => live.signal.throwIfAborted(),
          (mcpServers) =>
            setupAcpSession(
              { protocolVersion: 1, agentCapabilities: { loadSession: true } },
              { cwd: profile, mcpServers, sessionId },
              async (method, params, schema, receive) => {
                requests.push(method)
                assert(params && typeof params === 'object' && 'mcpServers' in params)
                wire = McpServerSchema.array().parse(params.mcpServers)
                const control = wire.find((entry) => entry.name === 'orca-control')
                assert(control && isStdioMcpServer(control))
                expect(control.args).toEqual(['mcp', 'control'])
                childEnv = Object.fromEntries(control.env.map(({ name, value }) => [name, value]))
                expect(wire).toContainEqual(configured)
                expect(childEnv).not.toHaveProperty('ORCA_BOT_TOOLS_TOKEN')
                const response = schema.parse(sessionId ? {} : { sessionId: 'provider-chat' })
                receive?.(response)
                return response
              }
            )
        )
        expect(requests).toEqual([sessionId ? 'session/load' : 'session/new'])
        const token = await readOrcaControlCallerFile(childEnv)
        assert(token)
        expect(JSON.stringify(wire)).not.toContain(token)
        expect(childEnv.ORCA_CONTROL_EXPECTED_PRINCIPAL).toBe(principal)
        const caller = sharedToolProcessCaller(token)
        expect(caller?.ORCA_AGENT_SESSION_ID).toBe(identity)
        expect(caller?.ORCA_BOT_TOOLS_TOKEN).toBe(tools.env.ORCA_BOT_TOOLS_TOKEN)
        return token
      }
      const old = await open(first)
      const closeOld = child.withdrawControlCaller
      const active = await open(resumed, 'provider-chat')
      expect(sharedToolProcessCaller(old)).toBeNull()
      closeOld()
      expect(sharedToolProcessCaller(active)).not.toBeNull()
      child.withdrawControlCaller()
      expect(sharedToolProcessCaller(active)).toBeNull()
      const ownControl = { ...configured, name: 'orca-control' }
      const shadowed = await acpLaunchServers(tools, [ownControl], false, true)
      expect(shadowed.bindControlMcp).toBeUndefined()
      expect(shadowed.mcpServers).toEqual([ownControl])
    } finally {
      child.withdrawControlCaller()
      first.abort()
      resumed.abort()
      refused.abort()
      if (botId) {
        await botToolRelay.revoke(botId)
        botToolRelay.close()
      }
      await rm(profile, { recursive: true, force: true })
    }
  }
)

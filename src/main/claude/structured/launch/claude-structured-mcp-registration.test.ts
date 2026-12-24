import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { claudeProviderHandle } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { SessionMcpTools } from '../../../mcp-servers/session-mcp-tools'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { createClaudeStructuredLaunchResolver } from '../../../runtime/agent-session/launch/structured-agent-launch-composition.test-support'

it('reapplies Claude MCP registration when resuming without shadowing the user config', async () => {
  const root = await mkdtemp(join(tmpdir(), 'claude-mcp-registration-'))
  try {
    const config = join(root, 'account')
    const workspace = join(root, 'project')
    const cwd = join(workspace, 'nested')
    await Promise.all([mkdir(config), mkdir(cwd, { recursive: true })])
    await Promise.all([
      writeFile(join(config, '.claude.json'), '{"mcpServers":{"user":{"command":"user-mcp"}}}'),
      writeFile(
        join(workspace, '.mcp.json'),
        '{"mcpServers":{"project":{"command":"project-mcp"}}}'
      ),
      writeFile(join(cwd, 'external.json'), '{"mcpServers":{"extra":{"command":"extra-mcp"}}}')
    ])

    const sessionId = 'claude-orca-session'
    let record = agentSessionRecordFixture({
      sessionId,
      accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: config }
    })
    const nativeSessionId = '58785f77-a44f-411e-be16-73b69af59981'
    const handle = claudeProviderHandle(nativeSessionId, null)
    const resolve = createClaudeStructuredLaunchResolver({
      store: { getRecord: () => record, pinLaunchDirectory: async () => record },
      resolveWorkspacePath: async () => cwd,
      resolveInheritedEnv: async () => ({}),
      resolveCommand: async () => ({ command: 'claude', prefixArgs: [] }),
      resolveLaunchArgs: () => ['--mcp-config', 'external.json'],
      resolveAuthPolicy: () => ({ account: 'system' }),
      hasTranscript: async () => true,
      resolveToolServers: async (record) =>
        SessionMcpTools.for(
          {
            grant: async () => {
              throw new Error('stdio servers need no relay')
            }
          },
          { bot: null, agent: 'claude' },
          {
            host: {
              folder: root,
              servers: [
                ...['user', 'project', 'extra'].map((name) => ({
                  name,
                  command: 'duplicate',
                  args: []
                })),
                {
                  name: 'orca-control',
                  command: 'orca',
                  args: ['mcp', 'control'],
                  env: { ORCA_AGENT_SESSION_ID: record.sessionId }
                }
              ]
            }
          }
        )
    })
    const identity = { sessionId, workspaceId: 'workspace-1', hostId: 'local', agent: 'claude' }
    const fresh = await resolve({ identity: { ...identity, providerHandle: null } })
    record = {
      ...record,
      providerHandleChain: [
        { handle, linkId: 'claude-native-link', origin: 'created', mintedAtFence: 1, observedAt: 0 }
      ]
    }
    const resumed = await resolve({ identity: { ...identity, providerHandle: handle } })

    expect(fresh.options.sessionId).toBeDefined()
    expect(resumed.options.resume).toBe(nativeSessionId)
    for (const { options } of [fresh, resumed]) {
      expect(options.mcpServers).toEqual({
        'orca-control': {
          type: 'stdio',
          command: 'orca',
          args: ['mcp', 'control'],
          env: { ORCA_AGENT_SESSION_ID: 'claude-orca-session' }
        }
      })
      expect(options.extraArgs?.['mcp-config']).toBe('external.json')
      expect(options.settingSources).toEqual(['user', 'project', 'local'])
      expect(options.permissionMode).toBe('default')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

import './testing/unused-default-rpc-methods.test-fixture'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import {
  ORCA_CONTROL_CALLER_FILE_ENV,
  orcaControlCallerFilePath
} from '../../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV } from '../../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { writeSecureFile } from '../../../../shared/secure-storage/secure-file'
import {
  forgetKeptSharedToolChat,
  restoreKeptSharedToolCaller
} from '../../agent-session/environment/shared-tool-process-callers'
import { OrcaRuntimeService } from '../../orca-runtime'
import { STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS } from '../methods/structured-sessions/identity/structured-agent-session-tool-caller'
import { loadPermissionMcp, startPermissionFixture } from './testing/orca-control-mcp.test-fixture'

it('refuses to start MCP with a revoked caller token even when an inherited session is present', async () => {
  const runtime = new OrcaRuntimeService()
  const host = await startPermissionFixture(runtime, STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS)
  const chat = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const inheritedChat = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const token = 'B'.repeat(43)
  try {
    const { runOrcaControlMcp } = await loadPermissionMcp()
    restoreKeptSharedToolCaller(chat, {
      owner: 'synthetic-bot',
      token,
      caller: { ORCA_AGENT_SESSION_ID: chat, ORCA_BOT_TOOLS_TOKEN: 'synthetic-bot-token' }
    })
    expect(await host.runtimeClient().call('agentSession.toolCaller', { token })).toMatchObject({
      result: { env: { ORCA_AGENT_SESSION_ID: chat, ORCA_BOT_TOOLS_TOKEN: 'synthetic-bot-token' } }
    })
    forgetKeptSharedToolChat(chat, token)
    const carrier = randomUUID()
    const path = orcaControlCallerFilePath(host.userDataPath, carrier)
    if (!path) {
      throw new Error('Could not resolve the fixture grant location')
    }
    expect(writeSecureFile(path, token, { ownerOnly: true })).toBe(true)
    vi.stubEnv(ORCA_CONTROL_CALLER_FILE_ENV, carrier)
    vi.stubEnv(ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV, 'bot')
    vi.stubEnv('ORCA_STRUCTURED_SESSION', '1')
    vi.stubEnv('ORCA_AGENT_SESSION_ID', inheritedChat)

    await expect(runOrcaControlMcp()).rejects.toMatchObject({ code: 'session_tool_caller_ended' })
  } finally {
    forgetKeptSharedToolChat(chat, token)
    await host.close()
  }
})

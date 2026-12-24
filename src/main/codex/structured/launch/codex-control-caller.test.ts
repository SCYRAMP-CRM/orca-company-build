import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { readOrcaControlCallerFile } from '../../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { loadWindowsSecurity } from '../../../../shared/secure-storage/windows-security-addon'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import { orcaControlWslServer } from '../../../mcp-servers/orca-control-server'
import { sharedToolProcessCaller } from '../../../runtime/agent-session/environment/shared-tool-process-callers'
import { openCodexThread } from '../threads/codex-structured-thread-open'
import { codexControlCallerThreadConfig } from './codex-control-caller'

const canProtectFiles = process.platform !== 'win32' || !('error' in loadWindowsSecurity())

describe('Codex Orca Control caller carrier', () => {
  it.skipIf(!canProtectFiles).each([
    { principal: 'owner', resumeThreadId: null, botId: null },
    { principal: 'scoped bot', resumeThreadId: 'saved-codex-thread', botId: 'fixture-bot' }
  ])(
    'preserves the $principal caller at open and revokes it at close',
    async ({ resumeThreadId, botId }) => {
      const profile = await mkdtemp(join(tmpdir(), 'orca-control-codex-'))
      const otherProfile = await mkdtemp(join(tmpdir(), 'orca-control-other-'))
      const live = new AbortController()
      try {
        installFakeAppEnvironment({ getPath: () => profile })
        const sessionId = 'fixture-session'
        const server = await orcaControlWslServer(
          'orca',
          sessionId,
          botId === null ? 'owner' : 'bot'
        )
        if (!server || !('command' in server) || !server.env) {
          throw new Error('Missing first-party fixture server')
        }
        const env = server.env
        env.ORCA_USER_DATA_PATH = profile
        const commandEnv = botId
          ? { ORCA_BOT_TOOLS_TOKEN: (await botToolRelay.grant(botId, { bot: profile })).token }
          : undefined
        const config = {
          'mcp_servers.orca-control.command': server.command,
          'mcp_servers.orca-control.args': server.args,
          'mcp_servers.orca-control.env': env
        }
        expect(
          (
            await codexControlCallerThreadConfig(
              { threadConfig: config, commandEnv, orcaControl: { server, botId } },
              'other-session',
              live.signal
            )
          )?.['mcp_servers.orca-control.enabled']
        ).toBe(false)
        expect(
          (
            await codexControlCallerThreadConfig(
              { threadConfig: config, orcaControl: { server, botId: 'fixture-bot' } },
              sessionId,
              live.signal
            )
          )?.['mcp_servers.orca-control.enabled']
        ).toBe(false)
        const threadConfig = await codexControlCallerThreadConfig(
          { threadConfig: config, commandEnv, orcaControl: { server, botId } },
          sessionId,
          live.signal
        )
        const mcpEnv = z
          .record(z.string(), z.string())
          .parse(threadConfig?.['mcp_servers.orca-control.env'])
        const token = await readOrcaControlCallerFile(mcpEnv)
        if (!token) {
          throw new Error('Codex MCP launch did not get its protected caller')
        }
        expect(sharedToolProcessCaller(token)).toEqual({
          ORCA_AGENT_SESSION_ID: sessionId,
          ...commandEnv
        })
        await openCodexThread(
          {
            request: async (method, params) => {
              expect(method).toBe(resumeThreadId ? 'thread/resume' : 'thread/start')
              const wire = JSON.stringify(params)
              expect(wire).not.toContain(token)
              expect(wire).not.toContain('ORCA_BOT_TOOLS_TOKEN')
              expect(params?.config).toEqual(threadConfig)
              return { thread: { id: resumeThreadId ?? 'fresh-codex-thread' } }
            }
          },
          { cwd: profile, resumeThreadId, threadConfig },
          null
        )
        expect(await readOrcaControlCallerFile(env)).toBeNull()
        expect(
          await readOrcaControlCallerFile({ ...mcpEnv, ORCA_USER_DATA_PATH: otherProfile })
        ).toBeNull()
        live.abort()
        expect(sharedToolProcessCaller(token)).toBeNull()
        await expect.poll(() => readOrcaControlCallerFile(mcpEnv)).toBeNull()
      } finally {
        live.abort()
        if (botId) {
          await botToolRelay.revoke(botId)
          botToolRelay.close()
        }
        await rm(profile, { recursive: true, force: true })
        await rm(otherProfile, { recursive: true, force: true })
      }
    }
  )

  it('refuses file locators outside the carrier directory', async () => {
    const profile = tmpdir()
    expect(
      await readOrcaControlCallerFile({
        ORCA_USER_DATA_PATH: profile,
        ORCA_CONTROL_CALLER_FILE: '../outside'
      })
    ).toBeNull()
  })
})

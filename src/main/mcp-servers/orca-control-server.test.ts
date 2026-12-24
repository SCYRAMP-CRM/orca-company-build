import { describe, expect, it } from 'vitest'
import { BOT_TOOLS_TOKEN_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { sharedToolProcessCaller } from '../runtime/agent-session/environment/shared-tool-process-callers'
import { issueOrcaControlCallerGrant, orcaControlWslServer } from './orca-control-server'

describe('first-party Orca Control caller grants', () => {
  it('accepts only an issued server and a scoped caller, then revokes the grant', async () => {
    const server = await orcaControlWslServer('/managed/orca', undefined, 'bot')
    if (!server) {
      throw new Error('Expected first-party server')
    }
    expect(
      issueOrcaControlCallerGrant(
        { name: 'orca-control', command: '/managed/orca', args: ['mcp', 'control'] },
        { terminalHandle: 'term_owner', botId: null },
        {}
      )
    ).toBeNull()
    expect(
      issueOrcaControlCallerGrant(server, { terminalHandle: 'term_bot', botId: 'bot-1' }, {})
    ).toBeNull()

    const grant = issueOrcaControlCallerGrant(
      server,
      { terminalHandle: 'term_bot', botId: 'bot-1' },
      { [BOT_TOOLS_TOKEN_ENV]: 'live-bot-grant' }
    )
    if (!grant) {
      throw new Error('Expected scoped caller grant')
    }
    expect(sharedToolProcessCaller(grant.token)).toEqual({
      ORCA_TERMINAL_HANDLE: 'term_bot',
      [BOT_TOOLS_TOKEN_ENV]: 'live-bot-grant'
    })
    grant.revoke()
    expect(sharedToolProcessCaller(grant.token)).toBeNull()
  })
})

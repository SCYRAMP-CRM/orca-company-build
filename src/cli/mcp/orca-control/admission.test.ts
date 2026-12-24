import { describe, expect, it } from 'vitest'
import {
  BOT_TOOLS_TOKEN_ENV,
  ORCA_AGENT_SESSION_ID_ENV,
  ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV,
  ORCA_SHARED_TOOL_PROCESS_PROVIDER_ENV
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { expectedControlCaller, OrcaControlAdmission } from './admission'

const sessionId = 'chat-1'

function launch(principal: 'owner' | 'bot'): NodeJS.ProcessEnv {
  return {
    [ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]: principal,
    [ORCA_AGENT_SESSION_ID_ENV]: sessionId,
    [ORCA_SHARED_TOOL_PROCESS_PROVIDER_ENV]: 'codex'
  }
}

describe('Orca Control caller admission', () => {
  it('rechecks nested status before a mutation and closes the reentrant scope afterward', async () => {
    const env = launch('owner')
    const expected = expectedControlCaller(env)
    if (!expected) {
      throw new Error('Expected owner launch claim')
    }
    let exchanges = 0
    const admission = new OrcaControlAdmission('owner-token', expected, env, async () => {
      exchanges++
      return { env: { [ORCA_AGENT_SESSION_ID_ENV]: sessionId } }
    })
    const result = await admission.run(async () => {
      expect(admission.inCurrentCall()).toBe(true)
      return admission.runInternalStatus(async () => 'preflight')
    })
    expect(result).toBe('preflight')
    expect(exchanges).toBe(2)
    await expect(admission.runInternalStatus(async () => 'late')).rejects.toThrow(
      'no admitted parent'
    )
    await admission.check()
    expect(exchanges).toBe(3)
  })

  it('requires a positive owner or bot grant and rechecks revocation', async () => {
    expect(expectedControlCaller({})).toBeNull()
    const ownerEnv = launch('owner')
    const ownerExpected = expectedControlCaller(ownerEnv)
    if (!ownerExpected) {
      throw new Error('Expected owner launch claim')
    }
    let ownerLive = true
    const owner = new OrcaControlAdmission('owner-token', ownerExpected, ownerEnv, async () => ({
      env: ownerLive ? { [ORCA_AGENT_SESSION_ID_ENV]: sessionId } : null
    }))
    await owner.check()
    ownerLive = false
    await expect(owner.check()).rejects.toThrow()

    const botEnv = launch('bot')
    const botExpected = expectedControlCaller(botEnv)
    if (!botExpected) {
      throw new Error('Expected bot launch claim')
    }
    const bot = new OrcaControlAdmission('bot-token', botExpected, botEnv, async () => ({
      env: { [ORCA_AGENT_SESSION_ID_ENV]: sessionId, [BOT_TOOLS_TOKEN_ENV]: 'bot-grant' }
    }))
    await bot.check()
    expect(botEnv[BOT_TOOLS_TOKEN_ENV]).toBe('bot-grant')

    const mismatched = new OrcaControlAdmission('wrong', botExpected, launch('bot'), async () => ({
      env: { [ORCA_AGENT_SESSION_ID_ENV]: 'different-session', [BOT_TOOLS_TOKEN_ENV]: 'bot-grant' }
    }))
    await expect(mismatched.check()).rejects.toThrow('does not match')
    const missingBotGrant = new OrcaControlAdmission(
      'missing',
      botExpected,
      launch('bot'),
      async () => ({
        env: { [ORCA_AGENT_SESSION_ID_ENV]: sessionId }
      })
    )
    await expect(missingBotGrant.check()).rejects.toThrow('does not match')
  })
})

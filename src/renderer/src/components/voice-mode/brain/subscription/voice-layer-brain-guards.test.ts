import { describe, expect, it } from 'vitest'
import { openFakeBrain, runTurn, user } from './voice-layer-brain-test-run'
import { voiceLayerPermissionVerdict } from './voice-layer-session-policy'

describe('voiceLayerPermissionVerdict', () => {
  it('is ask only when every mode the host reports is ask', () => {
    expect(voiceLayerPermissionVerdict({ permissionMode: 'ask' })).toBe('ask')
    expect(
      voiceLayerPermissionVerdict({ permissionMode: 'ask', runningPermissionMode: 'ask' })
    ).toBe('ask')
    expect(
      voiceLayerPermissionVerdict({ permissionMode: 'ask', runningPermissionMode: 'full-access' })
    ).toBe('other')
    expect(voiceLayerPermissionVerdict({ permissionMode: 'auto' })).toBe('other')
    expect(voiceLayerPermissionVerdict({})).toBe('unknown')
    expect(voiceLayerPermissionVerdict(undefined)).toBe('unknown')
  })
})

describe('Subscription brain guards', () => {
  it('sets the permission mode back to ask before a turn, and then answers', async () => {
    const { env, brain } = await openFakeBrain(() => ({ chunks: ['Idle.'] }))
    env.permission.summary = 'full-access'
    env.permission.options = 'ask'
    const result = await runTurn(brain, user('status?'))
    expect(env.calls.setAsk).toBe(1)
    expect(result.error).toBeNull()
    expect(result.text).toBe('Idle.')
  })

  it('sends nothing to a session whose permission mode will not go back to ask', async () => {
    const { env, brain } = await openFakeBrain(() => ({ chunks: ['Idle.'] }))
    env.permission.summary = 'auto'
    env.permission.options = 'auto'
    const sendsBefore = env.sends.length
    const result = await runTurn(brain, user('status?'))
    expect(result.error).toMatchObject({
      voiceError: { code: 'layer-failed', detail: 'voice layer is not in ask mode' }
    })
    expect(env.sends.length).toBe(sendsBefore)
  })

  it('fails the running turn at once when the voice layer chat disappears, and every later one', async () => {
    const { env, brain } = await openFakeBrain(() => ({
      chunks: ['The agent', ' is idle.'],
      hold: true
    }))
    const result = await runTurn(brain, user('status?'), { onText: () => env.closeFromOutside() })
    expect(result.error).toMatchObject({
      voiceError: { code: 'layer-failed', detail: 'voice layer chat was closed' }
    })
    expect(result.text).toBe('The agent')
    const sendsBefore = env.sends.length
    const later = await runTurn(brain, user('hello?'))
    expect(later.error).toMatchObject({
      voiceError: { code: 'layer-failed', detail: 'voice layer chat was closed' }
    })
    expect(env.sends.length).toBe(sendsBefore)
    env.release()
  })

  it('closes and deletes its own session on close, and turns after it fail', async () => {
    const { env, brain } = await openFakeBrain(() => ({ chunks: ['Idle.'] }))
    await brain.close()
    expect(env.calls.close).toBe(1)
    expect(env.calls.deleted).toBe(1)
    expect(env.calls.released).toEqual([true])
    const after = await runTurn(brain, user('status?'))
    expect(after.error).toMatchObject({ voiceError: { code: 'layer-failed' } })
  })
})

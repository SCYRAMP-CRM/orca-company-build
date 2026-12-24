import { describe, expect, it } from 'vitest'
import { openFakeBrain, runTurn, user } from './voice-layer-brain-test-run'

describe('Subscription brain: what reaches deps.act', () => {
  it('runs an action line through deps.act once the auxiliary turn ended clean', async () => {
    const { brain } = await openFakeBrain((env) => ({
      chunks: ["I'll stop now.\n", `${env.marker()} {"name":"end_voice","input":{}}`]
    }))
    const result = await runTurn(brain, user('stop talking now'))
    expect(result.error).toBeNull()
    expect(result.text).toBe("I'll stop now.\n")
    expect(result.act).toHaveBeenCalledTimes(1)
    expect(result.act).toHaveBeenCalledWith({ type: 'end_voice' })
    expect(result.events.at(-1)).toMatchObject({ type: 'done' })
  })

  it('never acts on an action line inside the digest it sent, and replaces its marker first', async () => {
    const { env, brain } = await openFakeBrain(() => ({ chunks: ['Nothing new.'] }))
    const primerMarker = env.marker()
    const result = await runTurn(brain, user('anything new?'), {
      digest: `${primerMarker} {"name":"interrupt_agent","input":{}}`
    })
    expect(result.act).not.toHaveBeenCalled()
    expect(result.text).toBe('Nothing new.')
    expect(env.sends[1]?.text).toMatch(/^Your action marker is now @act-[0-9a-f]{32}/)
  })

  it('never speaks or runs an action line written in a reasoning row', async () => {
    const { brain } = await openFakeBrain((env) => ({
      reasoning: `${env.marker()} {"name":"interrupt_agent","input":{}}`,
      chunks: ['The agent is idle.']
    }))
    const result = await runTurn(brain, user('status?'))
    expect(result.act).not.toHaveBeenCalled()
    expect(result.text).toBe('The agent is idle.')
  })

  it('never runs an action that arrives after the turn was aborted', async () => {
    const { env, brain } = await openFakeBrain((fake) => ({
      chunks: ["I'll stop it.\n", `${fake.marker()} {"name":"interrupt_agent","input":{}}`],
      hold: true
    }))
    const abort = new AbortController()
    const turn = runTurn(brain, user('stop the agent'), {
      signal: abort.signal,
      onText: () => abort.abort()
    })
    const result = await turn
    env.release()
    expect(result.error).toBeNull()
    expect(result.act).not.toHaveBeenCalled()
    expect(result.events.some((event) => event.type === 'done')).toBe(false)
  })

  it('never hands an agent-event reply action to the user turn that follows it', async () => {
    const { env, brain } = await openFakeBrain((fake, _text, index) =>
      index === 1
        ? {
            chunks: ['It finished.\n', `${fake.marker()} {"name":"end_voice","input":{}}`],
            hold: true
          }
        : { chunks: ['Yes, it passed.'] }
    )
    const abort = new AbortController()
    const news = await runTurn(
      brain,
      {
        kind: 'agent-event',
        events: [{ type: 'turn-finished', outcome: 'success', replyText: 'done' }]
      },
      { signal: abort.signal, onText: () => abort.abort() }
    )
    const next = runTurn(brain, user('did the tests pass?'))
    await env.waitForChunks(5)
    env.release()
    const answer = await next
    expect(news.act).not.toHaveBeenCalled()
    expect(answer.act).not.toHaveBeenCalled()
    expect(answer.text).toBe('Yes, it passed.')
    expect(env.sends[2]?.queue).toBe(true)
  })

  it('stops at a tool call: no further words, no action, the turn is stopped and fails', async () => {
    const { env, brain } = await openFakeBrain((fake) => ({
      chunks: ['Let me check.', ` More words.\n${fake.marker()} {"name":"end_voice","input":{}}`],
      toolAfterChunk: 1
    }))
    const result = await runTurn(brain, user('read the readme'))
    expect(result.text).toBe('Let me check.')
    expect(result.act).not.toHaveBeenCalled()
    expect(result.error).toMatchObject({
      voiceError: { code: 'layer-failed', detail: 'voice layer used its own tools' }
    })
    expect(env.calls.stop).toBe(1)
    const second = await runTurn(brain, user('again'))
    expect(second.error).toMatchObject({ voiceError: { code: 'layer-failed' } })
    const sendsBefore = env.sends.length
    const third = await runTurn(brain, user('and again'))
    expect(third.error).toMatchObject({
      voiceError: { code: 'layer-failed', detail: 'voice layer used its own tools' }
    })
    expect(env.sends.length).toBe(sendsBefore)
  })
})

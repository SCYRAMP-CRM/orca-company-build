// A scripted session end to end through the real controller, with stand-in engines, brain and
// chat: listen, think, speak, a send, a request readout answered by voice, the receipts, and stop.
// The transcript is the invariant: phases, cues, spoken lines and chat actions in order.
import { expect, it } from 'vitest'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { approvalRequest } from './test-stand-ins/fake-bridge'

it('runs a full listen-think-speak cycle, a send and one request readout', async () => {
  const h = createFakeHarness()
  const transcript: string[] = []
  let lastPhase = ''
  h.controller.subscribe(() => {
    const { phase } = h.controller.getSnapshot()
    if (phase !== lastPhase) {
      lastPhase = phase
      transcript.push(`phase ${phase}`)
    }
  })
  const said = (): void => {
    for (const line of h.speaker().queue) {
      transcript.push(`say "${line}"`)
    }
    h.speaker().playAll()
  }

  await startListening(h)
  await userSays(h, 'Did the tests pass?')
  const answer = h.brain().lastTurn()
  answer.text('Yes, all 214 tests pass in the billing module. ')
  answer.done()
  await flushMicrotasks()
  said()
  await flushMicrotasks()

  await advanceSettled(h.clock, 2_000, 500)
  await userSays(h, 'Tell it to also update the changelog')
  const send = h.brain().lastTurn()
  send.text("I'll ask it to update the changelog. ")
  const sent = send.action({
    type: 'send_to_agent',
    text: 'Also update the changelog.',
    delivery: 'queue'
  })
  await advanceSettled(h.clock, 1_300)
  transcript.push(`act send -> ${JSON.stringify(await sent)}`)
  send.done()
  await flushMicrotasks()
  said()
  await flushMicrotasks()

  h.bridge.request = approvalRequest()
  h.bridge.emit({ type: 'needs-approval', request: h.bridge.request })
  await flushMicrotasks()
  said()
  await flushMicrotasks()
  h.clock.advance(400)
  await userSays(h, 'yes allow it')
  const allow = h.brain().lastTurn()
  const allowed = allow.action({ type: 'answer_approval', requestId: 'req-1', decision: 'allow' })
  await advanceSettled(h.clock, 1_300)
  transcript.push(`act allow -> ${JSON.stringify(await allowed)}`)
  allow.done()
  await flushMicrotasks()
  said()
  await flushMicrotasks()
  h.controller.stop()

  transcript.push(`cues ${h.cueLog().join(',')}`)
  transcript.push(`sends ${JSON.stringify(h.bridge.sends)}`)
  transcript.push(`approvals ${JSON.stringify(h.bridge.approvals)}`)
  transcript.push(`end ${h.controller.getSnapshot().lastEndReason}`)
  expect(transcript).toEqual([
    'phase starting',
    'phase listening',
    'phase hearing',
    'phase thinking',
    'say "Yes, all 214 tests pass in the billing module."',
    'phase speaking',
    'phase listening',
    'phase hearing',
    'phase thinking',
    'act send -> {"ok":true,"text":"Sent to the agent."}',
    `say "I'll ask it to update the changelog."`,
    'say "Sent to the agent."',
    'phase speaking',
    'phase listening',
    'phase thinking',
    'say "The agent asks for permission."',
    'say "Run command: npm test"',
    'say "Say allow or deny."',
    'phase speaking',
    'phase listening',
    'phase hearing',
    'phase thinking',
    'act allow -> {"ok":true,"text":"Allowed."}',
    'say "Allowed."',
    'phase speaking',
    'phase listening',
    'phase off',
    'cues session-start,heard,heard,attention,heard,session-end',
    `sends [{"body":"[Voice mode. Speech recognition heard: \\"Tell it to also update the changelog\\"]\\nAlso update the changelog.","delivery":"queue"}]`,
    'approvals [{"requestId":"req-1","revision":1,"decision":"allow","denyReason":"yes allow it"}]',
    'end user'
  ])
  if (process.env.VOICE_SCRIPTED_RUN_LOG === '1') {
    console.info(transcript.join('\n'))
  }
})

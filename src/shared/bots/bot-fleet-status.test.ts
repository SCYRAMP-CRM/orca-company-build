import { expect, it } from 'vitest'
import { spokenFleetStatusRequest, spokenFleetStatusAnswer } from './bot-fleet-status'

it('separates explicit read-only status from transfers and work requests', () => {
  expect(spokenFleetStatusRequest('What is everyone doing?')).toEqual({ kind: 'all' })
  expect(spokenFleetStatusRequest('What is Orca Bot working on?')).toEqual({
    kind: 'named',
    name: 'Orca Bot'
  })
  expect(spokenFleetStatusRequest('Transfer me to Orca Bot')).toBeNull()
  expect(spokenFleetStatusRequest('Ask Orca Bot for a status update')).toBeNull()
  expect(spokenFleetStatusRequest('Write “what is everyone doing” in the notes')).toBeNull()
})

it('clarifies a named status when several authorized agents match', () => {
  const request = { kind: 'named' as const, name: 'Chat 4' }
  expect(
    spokenFleetStatusAnswer(request, [
      { name: 'Chat 4 in Docs', summary: 'working' },
      { name: 'Chat 4 in App', summary: 'waiting' }
    ])
  ).toContain('More than one agent')
  expect(
    spokenFleetStatusAnswer(request, [{ name: 'Agent status', summary: 'unavailable' }])
  ).toContain('unavailable')
  expect(spokenFleetStatusAnswer(request, [])).toContain("couldn't find")
})

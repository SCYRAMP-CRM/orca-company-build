import { expect, it } from 'vitest'
import { spokenFleetRelayRequest } from './bot-fleet-relay'

it('recognizes one explicit relay without taking status, transfer or nested instructions', () => {
  expect(spokenFleetRelayRequest('Tell Chat 4 to fix the layout')).toEqual({
    kind: 'tell',
    targetName: 'Chat 4',
    request: 'fix the layout'
  })
  expect(spokenFleetRelayRequest('Ask Orca Bot why the build failed')).toEqual({
    kind: 'ask',
    targetName: 'Orca Bot',
    request: 'why the build failed'
  })
  expect(spokenFleetRelayRequest('Tell Chat 1 to go on')).toEqual({
    kind: 'tell',
    targetName: 'Chat 1',
    request: 'go on'
  })
  expect(spokenFleetRelayRequest('What is Chat 4 doing?')).toBeNull()
  expect(spokenFleetRelayRequest('Transfer me to Chat 4')).toBeNull()
  expect(spokenFleetRelayRequest('Tell Chat 4 to ask Orca Bot to fix it')).toBeNull()
  expect(spokenFleetRelayRequest('Ask the bot to check the build')).toBeNull()
  expect(spokenFleetRelayRequest('Please write “Tell Chat 4 to fix it”')).toBeNull()
})

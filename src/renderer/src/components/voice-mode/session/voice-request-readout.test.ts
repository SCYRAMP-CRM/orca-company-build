// Shared brief 3.3: the core's own readout of a request. Review CRIT-4 (coordinator's decision): a
// session without a microphone monitor offers an approval for deny only.
import { describe, expect, it } from 'vitest'
import type { VoicePendingRequest } from '../contracts'
import { readoutParts } from './voice-request-readout'

const approval: VoicePendingRequest = {
  kind: 'approval',
  requestId: 'req-1',
  revision: 1,
  summary: 'Run a command?: mkdir voice-check-two',
  voice: { allow: true, deny: true },
  presented: false
}

describe('approval readout', () => {
  it('says allow or deny when voice may allow', () => {
    expect(readoutParts(approval, false, true)).toEqual({
      leadIn: 'The agent asks for permission.',
      summary: 'Run a command?: mkdir voice-check-two',
      tail: 'Say allow or deny.'
    })
  })

  it.each([false, true])('offers only permitted choices even on a repeat (short=%s)', (short) => {
    const choices = (allow: boolean, deny: boolean, mayAllow: boolean): string => {
      const request = { ...approval, voice: { allow, deny } }
      const parts = readoutParts(request, short, mayAllow)
      return `${parts.leadIn} ${parts.tail}`
    }
    expect(choices(true, true, false)).not.toMatch(/allow/i)
    expect(choices(false, true, true)).not.toMatch(/allow/i)
    expect(choices(true, false, true)).not.toMatch(/deny/i)
    expect(choices(false, false, true)).not.toMatch(/allow|deny/i)
  })
})

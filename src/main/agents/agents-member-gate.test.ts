import { describe, expect, it, vi } from 'vitest'
import { AGENTS_METHODS } from '../runtime/rpc/methods/agents/agents-methods'
import {
  forgetDeviceAccess,
  reevaluateFullDevices,
  rememberDeviceAccess,
  setAgentsDeviceDisconnector
} from './agents-device-access-cache'
import { RESTRICTED_DEVICE_METHODS } from './agents-member-gate'

describe('the restricted-device allowlist', () => {
  it('names only registered, non-privileged methods and always includes the access answer', () => {
    const registered = new Set<string>(AGENTS_METHODS.map((method) => method.name))
    expect(registered.has('agents.access.get')).toBe(true)
    expect(RESTRICTED_DEVICE_METHODS.has('agents.access.get')).toBe(true)
    for (const name of RESTRICTED_DEVICE_METHODS) {
      expect(name).not.toMatch(
        /^(bots|terminal|files|agentSession|nativeChat|orchestration|worktree|repo|git|settings|accounts|pairing|browser|session|updater|app)\./
      )
    }
  })
})

describe('losing full rights ends the device connections', () => {
  it('ends the connections open at that moment once, and not for the first or unchanged answers', async () => {
    const open = new Set<string>(['d-b#1'])
    const ended: string[] = []
    setAgentsDeviceDisconnector((deviceId) => {
      const taken = [...open].filter((id) => id.startsWith(`${deviceId}#`))
      return () => {
        ended.push(...taken)
        return taken.length
      }
    })
    vi.useFakeTimers()
    try {
      forgetDeviceAccess()
      rememberDeviceAccess('d-a', 1, 'restricted') // never had full rights here: nothing to end
      rememberDeviceAccess('d-b', 1, 'full')
      rememberDeviceAccess('d-b', 2, 'full')
      rememberDeviceAccess('d-b', 3, 'restricted') // full -> restricted
      open.add('d-b#2') // a page loaded right after the decision is gated from its first call and must survive
      rememberDeviceAccess('d-b', 4, 'restricted')
      await vi.advanceTimersByTimeAsync(450)
      expect(ended).toEqual(['d-b#1'])
    } finally {
      vi.useRealTimers()
      setAgentsDeviceDisconnector(null)
    }
  })
})

describe('a change of rights reaches idle full devices at the first call by anyone', () => {
  it('ends the connections open at that moment and leaves a page opened afterwards alone', async () => {
    const open = new Set<string>(['m-1#old'])
    const ended: string[] = []
    setAgentsDeviceDisconnector((deviceId) => {
      const taken = [...open].filter((id) => id.startsWith(`${deviceId}#`))
      return () => {
        ended.push(...taken)
        return taken.length
      }
    })
    vi.useFakeTimers()
    try {
      forgetDeviceAccess()
      rememberDeviceAccess('m-1', 1, 'full') // seen before the host was provisioned
      rememberDeviceAccess('o-1', 1, 'full')
      // the owner's call provisions the host: m-1 is now a member, o-1 stays an owner
      reevaluateFullDevices((id) => (id === 'o-1' ? 'full' : 'restricted'), 2)
      open.add('m-1#new') // the member's browser opens a page right after
      reevaluateFullDevices(() => 'restricted', 3) // nothing is 'full' any more except o-1: no second cut for m-1
      await vi.advanceTimersByTimeAsync(450)
      expect(ended.filter((id) => id.startsWith('m-1'))).toEqual(['m-1#old'])
      expect(ended.some((id) => id.startsWith('o-1'))).toBe(false)
    } finally {
      vi.useRealTimers()
      setAgentsDeviceDisconnector(null)
    }
  })
})

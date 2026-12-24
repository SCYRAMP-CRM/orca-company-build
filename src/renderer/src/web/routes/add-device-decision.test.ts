import { describe, expect, it } from 'vitest'
import type { ChatNamesStatus } from '../../../../shared/chat-names/chat-names-contract'
import { planAddDevice } from './add-device-decision'
import type { CrmDevice } from './web-devices-client'

const status = (over: Partial<ChatNamesStatus> = {}): ChatNamesStatus => ({
  connected: true,
  thisDeviceId: 'home-pc-0001',
  thisComputerName: 'Home PC',
  lastSentAt: null,
  problem: null,
  computers: [],
  chats: [],
  addresses: {},
  ...over
})
const device = (deviceId: string): CrmDevice => ({
  id: `row-${deviceId}`,
  deviceId,
  name: 'x',
  platform: null,
  addedAt: '2026-12-18T10:00:00.000Z',
  chatCount: null,
  mine: true
})

describe('planAddDevice', () => {
  it('offers nothing when this computer is already on the list', () => {
    expect(
      planAddDevice({ signedIn: true, status: status(), devices: [device('home-pc-0001')] })
    ).toEqual({ kind: 'none' })
  })

  it('offers to list a linked computer that is missing, with its own name', () => {
    expect(
      planAddDevice({ signedIn: true, status: status(), devices: [device('laptop-0002')] })
    ).toEqual({ kind: 'register', deviceId: 'home-pc-0001', name: 'Home PC' })
    expect(planAddDevice({ signedIn: true, status: status(), devices: [] }).kind).toBe('register')
  })

  it('offers to link a computer that has no id with the CRM yet', () => {
    expect(
      planAddDevice({
        signedIn: true,
        status: status({ connected: false, thisDeviceId: null }),
        devices: []
      })
    ).toEqual({ kind: 'connect', name: 'Home PC' })
  })

  it('offers nothing when the CRM list could not be read', () => {
    expect(planAddDevice({ signedIn: true, status: status(), devices: null })).toEqual({
      kind: 'none'
    })
  })

  it('without a CRM sign-in asks for a code only while the computer is not linked', () => {
    expect(
      planAddDevice({
        signedIn: false,
        status: status({ connected: false, thisDeviceId: null }),
        devices: null
      })
    ).toEqual({ kind: 'code', name: 'Home PC' })
    expect(planAddDevice({ signedIn: false, status: status(), devices: null })).toEqual({
      kind: 'none'
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { BindingsFileState } from './agents-bindings-file'
import { decideDeviceAccess } from './agents-member-gate'
import { makeHarness } from './agents-test-harness'

const ok = (
  value: Partial<{
    devices: { deviceId: string; userId: string; displayName: string; role?: 'owner' }[]
    revoked: string[]
    trusted: string[]
  }>
): BindingsFileState => ({
  state: 'ok',
  value: {
    exists: true,
    devices: value.devices ?? [],
    revoked: new Set(value.revoked ?? []),
    trusted: new Set(value.trusted ?? [])
  }
})
const missing: BindingsFileState = { state: 'missing' }
const malformed: BindingsFileState = { state: 'malformed' }

describe('provisioning is remembered, not re-derived from the file', () => {
  it("a never-provisioned host keeps today's behavior, even with a missing or damaged file", () => {
    const h = makeHarness()
    try {
      for (const file of [missing, malformed]) {
        expect(decideDeviceAccess(h.service, file, 'any-device').access).toBe('full')
      }
      expect(h.service.isProvisioned()).toBe(false)
    } finally {
      h.dispose()
    }
  })

  it('after provisioning, losing, damaging or emptying the file never loosens anything, across restarts', () => {
    const h = makeHarness()
    const file = ok({ trusted: ['t-1'], revoked: ['r-1'] })
    h.service.provisionDevice({
      deviceId: 'o-1',
      userId: 'owner',
      displayName: 'Owner',
      role: 'owner'
    })
    h.service.provisionDevice({ deviceId: 'm-1', userId: 'u-m', displayName: 'M' })
    expect(decideDeviceAccess(h.service, file, 't-1').access).toBe('full')
    expect(decideDeviceAccess(h.service, file, 'r-1').access).toBe('restricted')
    expect(h.service.isProvisioned()).toBe(true)
    let next = h
    for (const state of [missing, malformed, missing, malformed]) {
      next = next.reopen()
      expect(decideDeviceAccess(next.service, state, 'o-1').access).toBe('full') // owner device: DB binding
      expect(decideDeviceAccess(next.service, state, 't-1').access).toBe('full') // trusted: mirrored into the database
      expect(decideDeviceAccess(next.service, state, 'm-1').access).toBe('restricted')
      expect(decideDeviceAccess(next.service, state, 'r-1').access).toBe('restricted')
      expect(decideDeviceAccess(next.service, state, 'never-seen').access).toBe('restricted')
      expect(next.service.isProvisioned()).toBe(true)
    }
    next.dispose()
  })

  it('a revoked device stays restricted when the file loses its entry; a valid file can change the trusted list', () => {
    const h = makeHarness()
    try {
      h.service.provisionDevice({
        deviceId: 'o-1',
        userId: 'owner',
        displayName: 'Owner',
        role: 'owner'
      })
      decideDeviceAccess(h.service, ok({ trusted: ['t-1'], revoked: ['x-1'] }), 'x-1')
      expect(h.service.deviceRole('x-1')).toBe('revoked')
      expect(decideDeviceAccess(h.service, missing, 'x-1').access).toBe('restricted')
      expect(decideDeviceAccess(h.service, ok({}), 'x-1').access).toBe('restricted')
      // the owner (with a valid file) removes a trusted device
      expect(decideDeviceAccess(h.service, ok({}), 't-1').access).toBe('restricted')
    } finally {
      h.dispose()
    }
  })
})

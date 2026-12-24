// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { readJson, writeJson } from '../preload-api/web-storage'
import {
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment,
  type StoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'
import { scopedCrmStorageKey, setCrmAccountStorageScope } from './crm-account-storage'

const key = 'orca.web.previewProjects.v1'
const alice = 'a'.repeat(64)
const bob = 'b'.repeat(64)
const pairingKey = 'orca.web.runtimeEnvironment.v1'

const pairing = (id: string): StoredWebRuntimeEnvironment => ({
  id,
  name: 'Synthetic server',
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  runtimeId: null,
  preferredEndpointId: 'synthetic-endpoint',
  endpoints: [
    {
      id: 'synthetic-endpoint',
      kind: 'websocket',
      label: 'Synthetic',
      endpoint: 'wss://example.invalid',
      deviceToken: '',
      publicKeyB64: ''
    }
  ]
})

afterEach(() => {
  setCrmAccountStorageScope(null)
  document.querySelector('meta[name="orca-crm-gated"]')?.remove()
  localStorage.clear()
})

it('separates account records while preserving unassigned browser data', () => {
  localStorage.setItem(key, JSON.stringify({ repos: ['unassigned'] }))
  localStorage.setItem(pairingKey, JSON.stringify(pairing('unassigned')))
  const marker = document.createElement('meta')
  marker.name = 'orca-crm-gated'
  marker.content = 'dev'
  document.head.append(marker)

  expect(() => readJson(key, { repos: [] })).toThrow()
  setCrmAccountStorageScope(alice)
  expect(readJson(key, { repos: [] })).toEqual({ repos: [] })
  writeJson(key, { repos: ['alice'] })
  saveStoredWebRuntimeEnvironment(pairing('alice'))
  const aliceKey = scopedCrmStorageKey(key)

  setCrmAccountStorageScope(bob)
  expect(readJson(key, { repos: [] })).toEqual({ repos: [] })
  expect(readStoredWebRuntimeEnvironment()).toBeNull()
  writeJson(key, { repos: ['bob'] })
  saveStoredWebRuntimeEnvironment(pairing('bob'))
  expect(scopedCrmStorageKey(key)).not.toBe(aliceKey)

  setCrmAccountStorageScope(alice)
  expect(readJson(key, { repos: [] })).toEqual({ repos: ['alice'] })
  expect(readStoredWebRuntimeEnvironment()?.id).toBe('alice')
  expect(JSON.parse(localStorage.getItem(key) ?? '{}')).toEqual({ repos: ['unassigned'] })
  expect(JSON.parse(localStorage.getItem(pairingKey) ?? '{}').id).toBe('unassigned')
  setCrmAccountStorageScope(null)
  expect(() => readJson(key, { repos: [] })).toThrow()
})

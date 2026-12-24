import { describe, expect, it } from 'vitest'
import { onlineTailscaleDevices } from '../../../../../shared/tailscale/online-tailscale-devices'
import { TAILSCALE_DEVICE_METHODS } from './tailscale-devices'

describe('online Tailscale device projection', () => {
  it('returns the online host and peers once each without network or diagnostic fields', () => {
    const status = {
      BackendState: 'Running',
      Self: {
        ID: 'host',
        HostName: 'Orca',
        OS: 'windows',
        Online: true,
        TailscaleIPs: ['100.1.2.3'],
        PublicKey: 'secret'
      },
      Peer: {
        duplicate: { ID: 'host', HostName: 'Orca', OS: 'windows', Online: true },
        online: {
          ID: 'phone',
          HostName: 'Phone',
          OS: 'android',
          Online: true,
          DNSName: 'private.ts.net',
          Endpoints: ['private']
        },
        offline: { ID: 'offline', HostName: 'Old laptop', OS: 'linux', Online: false }
      }
    }
    expect(onlineTailscaleDevices(status)).toEqual([
      { name: 'Orca', os: 'windows', isOrcaHost: true },
      { name: 'Phone', os: 'android', isOrcaHost: false }
    ])
  })

  it('refuses a shared teammate before reading host status', async () => {
    const method = TAILSCALE_DEVICE_METHODS[0]
    expect(method.permission).toBe('host-admin')
    expect(method.share).toBe('not-shared')
    await expect(
      Reflect.apply(method.handler, null, [
        undefined,
        { callerScope: { kind: 'bot-share', botId: 'b', accountId: 'a' } }
      ])
    ).rejects.toThrow('Only the Orca host owner can view devices.')
    await expect(
      Reflect.apply(method.handler, null, [
        undefined,
        { callerScope: { kind: 'runtime-paired', grants: [], browser: true } }
      ])
    ).rejects.toThrow('Only the Orca host owner can view devices.')
  })
})

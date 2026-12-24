import { runProcess } from '@orca/process-host'
import {
  onlineTailscaleDevices,
  type OnlineTailscaleDevice
} from '../../../../../shared/tailscale/online-tailscale-devices'
import { defineMethod } from '../../core'

export async function readOnlineTailscaleDevices(): Promise<OnlineTailscaleDevice[]> {
  let stdout: string
  try {
    const result = await runProcess({
      program: process.platform === 'win32' ? 'tailscale.exe' : 'tailscale',
      args: ['status', '--json'],
      timeoutMs: 8_000,
      maxOutputBytes: 2 * 1024 * 1024,
      killOnOutputLimit: true
    })
    if (result.code !== 0 || result.timedOut || result.outputTruncated) {
      throw new Error('Tailscale status failed.')
    }
    stdout = result.stdout
  } catch {
    throw new Error('Could not read Tailscale status on the Orca host.')
  }
  try {
    return onlineTailscaleDevices(JSON.parse(stdout))
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Tailscale ')) {
      throw error
    }
    throw new Error('Could not read Tailscale status on the Orca host.')
  }
}

export const TAILSCALE_DEVICE_METHODS = [
  defineMethod({
    name: 'host.tailscale.onlineDevices',
    permission: 'host-admin',
    share: 'not-shared',
    params: null,
    handler: async (_params, context) => {
      if (context.callerScope && context.callerScope.kind !== 'owner') {
        throw new Error('Only the Orca host owner can view devices.')
      }
      return readOnlineTailscaleDevices()
    }
  })
]

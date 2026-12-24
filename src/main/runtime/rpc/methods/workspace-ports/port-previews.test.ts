import { expect, it, vi } from 'vitest'
import type {
  WorkspacePort,
  WorkspacePortScanResult
} from '../../../../../shared/workspace/ports/workspace-ports'
import { reserveBrowserTunnelOrcaListenerPort } from '../../../../browser/network/tunnels/browser-network-tunnel-destination-policy'
import { allowedGuestUrl } from '../../../../browser/backends/isolated-port-guest'
import { previewCandidates, previewCaller, supportsPortPreviews } from './port-previews'
import { previewControl } from './port-preview-stream'
import type { RpcContext } from '../../core'
vi.mock('../../../../agents/agents-host', () => ({}))
vi.mock('electron', () => ({}))
const app: WorkspacePort = {
  kind: 'workspace',
  id: 'a',
  bindHost: '127.0.0.1',
  connectHost: '127.0.0.1',
  port: 31416,
  pid: 88,
  protocol: 'http',
  owner: { repoId: 'r', displayName: 'A', worktreeId: 'floor1', path: '/', confidence: 'cwd' }
}
const scan = (...ports: WorkspacePort[]): WorkspacePortScanResult => ({
  platform: 'win32',
  scannedAt: 1,
  ports
})
const rows = (...ports: WorkspacePort[]) =>
  previewCandidates(scan(...ports), 'computer-a', 'principal')
it('pins a listener to computer, worktree, device and process', () => {
  const key = rows(app)[0]?.key
  expect(key).toHaveLength(64)
  expect(previewCandidates(scan(app), 'computer-b', 'principal')[0]?.key).not.toBe(key)
  expect(previewCandidates(scan(app), 'computer-a', 'other')[0]?.key).not.toBe(key)
  expect(rows({ ...app, pid: 100 })[0]?.key).not.toBe(key)
  expect(rows({ ...app, owner: { ...app.owner, worktreeId: 'second' } })[0]?.key).not.toBe(key)
})
it('refuses nonworkspace, ambiguous, nonlocal, and reserved services', () => {
  expect(rows({ ...app, kind: 'external' })).toEqual([])
  expect(rows({ ...app, kind: 'container' })).toEqual([])
  expect(rows({ ...app, pid: undefined })).toEqual([])
  expect(rows({ ...app, connectHost: '192.168.0.10' })).toEqual([])
  expect(rows({ ...app, advertisedUrl: 'https://untrusted.invalid' })).toEqual([])
  expect(rows(app, { ...app, pid: 222 })).toEqual([])
  const release = reserveBrowserTunnelOrcaListenerPort(app.port)
  try {
    expect(rows(app)).toEqual([])
  } finally {
    release()
  }
})
it('uses only the host workspace loopback destination', () => {
  expect(rows({ ...app, bindHost: '0.0.0.0', connectHost: 'localhost' })[0]?.origin).toBe(
    'http://127.0.0.1:31416'
  )
  expect(rows({ ...app, bindHost: '::1', connectHost: '::1' })[0]?.origin).toBe(
    'http://[::1]:31416'
  )
})
it('rejects cross-origin navigation, local schemes and external apps', () => {
  const origin = 'http://127.0.0.1:31416'
  expect(allowedGuestUrl(`${origin}/details?q=1`, origin)).toBe(true)
  for (const url of [
    'data:text/html,x',
    'javascript:alert(1)',
    'https://example.test',
    'http://127.0.0.1:31417',
    'intent://a',
    'file:///a',
    'http://a@127.0.0.1:31416/',
    `blob:${origin}/x`,
    'orca://a'
  ]) {
    expect(allowedGuestUrl(url, origin)).toBe(false)
  }
})
it('refuses phone, teammate, CLI and unpaired requests', () => {
  const web: Parameters<typeof previewCaller>[0] = {
    clientKind: 'runtime',
    callerScope: { kind: 'runtime-paired', grants: [], browser: true },
    pairedDeviceId: 'x',
    connectionId: 'c'
  }
  expect(previewCaller(web)).toBe(true)
  expect(previewCaller({ ...web, clientKind: 'mobile' })).toBe(false)
  expect(previewCaller({ ...web, pairedDeviceId: '' })).toBe(false)
  expect(
    previewCaller({ ...web, callerScope: { kind: 'bot-share', botId: 'b', accountId: 'a' } })
  ).toBe(false)
  expect(previewCaller({ ...web, caller: { kind: 'local-cli' } })).toBe(false)
  expect(previewCaller({ ...web, callerScope: { kind: 'runtime-paired', grants: [] } })).toBe(false)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: an absent offscreen backend short circuits the capability check.
  const noBackend = {
    ...web,
    runtime: { getOffscreenBrowserBackend: () => null }
  } as unknown as RpcContext
  expect(supportsPortPreviews(noBackend)).toBe(false)
})
it('accepts bounded input only, never a navigation target or host action', () => {
  const read = (value: object) => previewControl(new TextEncoder().encode(JSON.stringify(value)))
  expect(read({ type: 'back' })).toEqual({ type: 'back' })
  for (const input of [
    { type: 'tap', x: 12, y: 0 },
    { type: 'key', value: 'Ctrl+V' },
    { type: 'open', url: 'http://localhost' },
    { type: 'viewport', width: 5000, height: 610, percent: 100 },
    { type: 'text', value: 'y'.repeat(257) }
  ]) {
    expect(read(input)).toBeNull()
  }
})

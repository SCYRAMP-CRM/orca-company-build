import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { BOT_TOOLS_TOKEN_ENV } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { RuntimeClientError, type RuntimeCallOptions } from '../../runtime/connection/types'
import { registerBrowserDeviceTools } from './browser-device-tools'
import type { AppRuntime } from './app-runtime'

async function connect(
  run: (method: string, params: unknown, options?: RuntimeCallOptions) => unknown,
  principal: 'owner' | 'bot' = 'owner'
) {
  const server = new McpServer({ name: 'device-tools-test', version: '1.0.0' })
  const call = vi.fn(run)
  registerBrowserDeviceTools(
    server,
    {
      isRemote: false,
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Each case supplies the RPC reply under test.
      call: (async (...args) => ({
        id: 'request',
        ok: true,
        result: call(...args),
        _meta: { runtimeId: 'fixture-host' }
      })) as AppRuntime['call']
    },
    principal
  )
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'device-tools-test-client', version: '1.0.0' })
  onTestFinished(async () => {
    await client.close()
    await server.close()
  })
  await server.connect(serverSide)
  await client.connect(clientSide)
  return {
    client,
    call,
    invoke: (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: args })
  }
}

beforeEach(() => vi.stubEnv(BOT_TOOLS_TOKEN_ENV, undefined))
afterEach(() => vi.unstubAllEnvs())

const page = { workspaceId: 'folder:fixture', browserPageId: 'fixture-page' }
const browserClick = { ...page, expectedUrl: 'http://localhost:7432/form', element: '@e1' }

it('denies bot principals and refuses an injected bot caller before reaching host RPC', async () => {
  const unexpected = () => {
    throw new Error('Unexpected host access')
  }
  const bot = await connect(unexpected, 'bot')
  await expect(bot.client.listTools()).rejects.toMatchObject({ code: -32601 })
  const owner = await connect(unexpected)
  vi.stubEnv(BOT_TOOLS_TOKEN_ENV, 'fixture-token')
  await expect(owner.invoke('desktop_list_apps')).resolves.toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining('"code":"forbidden"') }]
  })
  expect(owner.call).not.toHaveBeenCalled()
})

it('rejects non-web and credential-bearing browser navigation before host RPC', async () => {
  const { invoke, call } = await connect(() => null)
  for (const url of [
    'javascript:void(0)',
    'file:///fixture.html',
    'https://user:pass@example.test/'
  ]) {
    await expect(invoke('browser_navigate', { ...page, url })).resolves.toMatchObject({
      isError: true
    })
  }
  expect(call).not.toHaveBeenCalled()
})

it('refuses browser input when the host cannot enforce the expected page URL', async () => {
  const { invoke, call } = await connect(() => ({ capabilities: [] }))
  await expect(invoke('browser_click', browserClick)).resolves.toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining('"code":"incompatible_runtime"') }]
  })
  expect(call.mock.calls.map(([method]) => method)).toEqual(['status.get'])
})

it('passes the expected URL only to the selected page and gives partial-action recovery without raw diagnostics', async () => {
  const { invoke } = await connect((method, params, options) => {
    if (method === 'status.get') {
      return { capabilities: ['browser.expect-url.v1'] }
    }
    expect(method).toBe('browser.click')
    expect(params).toEqual({
      worktree: 'id:folder:fixture',
      page: 'fixture-page',
      expectUrl: 'http://localhost:7432/form',
      element: '@e1'
    })
    expect(options?.preflightRuntimeId).toBe('fixture-host')
    throw new RuntimeClientError('browser_expected_url_mismatch', 'fixture diagnostic', {
      expectedUrl: browserClick.expectedUrl,
      actualUrl: 'http://localhost:7432/changed',
      browserPageId: page.browserPageId,
      mayHaveStarted: true
    })
  })
  const result = await invoke('browser_click', browserClick)
  expect(result).toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining('already have taken effect') }]
  })
  expect(JSON.stringify(result)).not.toContain('fixture diagnostic')
  expect(JSON.stringify(result)).not.toContain('/changed')
})

it('returns images as MCP image content and reports absent desktop capture', async () => {
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/bTn8AAAAASUVORK5CYII='
  const { invoke } = await connect((method) =>
    method === 'browser.screenshot'
      ? { data: png, format: 'png' }
      : { screenshot: null, screenshotStatus: { state: 'failed', code: 'permission_denied' } }
  )
  await expect(invoke('browser_screenshot', page)).resolves.toEqual({
    content: [{ type: 'image', data: png, mimeType: 'image/png' }]
  })
  await expect(
    invoke('desktop_screenshot', { app: 'Fixture', windowId: 3 })
  ).resolves.toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining('"code":"permission_denied"') }]
  })
})

it('requires a window and background capability before desktop input', async () => {
  const { invoke, call } = await connect(() => ({ supports: { input: { background: false } } }))
  const args = { app: 'Fixture', elementIndex: 1 }
  await expect(invoke('desktop_click', args)).resolves.toMatchObject({ isError: true })
  expect(call).not.toHaveBeenCalled()
  await expect(invoke('desktop_click', { ...args, windowIndex: 0 })).resolves.toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining('"code":"background_unavailable"') }]
  })
  expect(call.mock.calls.map(([method]) => method)).toEqual(['computer.capabilities'])
})

it('limits emulator input to the named workspace attachment and keeps stream endpoints private', async () => {
  const { invoke, call } = await connect((method, params) => {
    if (method === 'emulator.list') {
      return {
        sessions: [
          {
            worktreeId: 'folder:fixture',
            deviceUdid: 'emulator-5554',
            backend: 'android',
            wsUrl: 'ws://localhost:7432'
          }
        ]
      }
    }
    expect(method).toBe('emulator.tap')
    expect(params).toEqual({
      worktree: 'id:folder:fixture',
      device: 'emulator-5554',
      x: 0.3,
      y: 0.7
    })
    return { ok: true }
  })
  const args = { workspaceId: 'folder:fixture', deviceId: 'emulator-5554', x: 0.3, y: 0.7 }
  await expect(
    invoke('emulator_tap', { ...args, workspaceId: 'folder:other' })
  ).resolves.toMatchObject({ isError: true })
  await expect(
    invoke('emulator_tap', { ...args, deviceId: 'emulator-5556' })
  ).resolves.toMatchObject({ isError: true })
  expect(call.mock.calls.map(([method]) => method)).toEqual(['emulator.list', 'emulator.list'])
  await expect(invoke('emulator_tap', args)).resolves.toMatchObject({
    content: [{ text: '{"ok":true}' }]
  })
  const sessions = await invoke('emulator_list_sessions', { workspaceId: args.workspaceId })
  expect(sessions).toMatchObject({
    content: [
      { text: '[{"workspaceId":"folder:fixture","deviceId":"emulator-5554","backend":"android"}]' }
    ]
  })
})

it('binds app launch, one-permission changes and bounded logs to the attached device', async () => {
  const args = { workspaceId: 'folder:fixture', deviceId: 'emulator-5554' }
  const { invoke, call } = await connect((method) =>
    method === 'emulator.list'
      ? {
          sessions: [
            {
              worktreeId: args.workspaceId,
              deviceUdid: args.deviceId,
              backend: 'android'
            }
          ]
        }
      : { ok: true }
  )
  await expect(
    invoke('emulator_set_permission', {
      ...args,
      op: 'reset',
      package: 'org.example.app'
    })
  ).resolves.toMatchObject({ isError: true })
  await expect(invoke('emulator_logcat', { ...args, lines: 501 })).resolves.toMatchObject({
    isError: true
  })
  expect(call).not.toHaveBeenCalled()

  await expect(
    invoke('emulator_launch_app', {
      ...args,
      workspaceId: 'folder:other',
      package: 'org.example.app'
    })
  ).resolves.toMatchObject({ isError: true })
  expect(call.mock.calls.map(([method]) => method)).toEqual(['emulator.list'])

  await invoke('emulator_launch_app', { ...args, package: 'org.example.app' })
  await invoke('emulator_set_permission', {
    ...args,
    op: 'grant',
    package: 'org.example.app',
    permission: 'android.permission.CAMERA'
  })
  await invoke('emulator_logcat', { ...args, lines: 20, filters: ['org.example.app'] })
  expect(call.mock.calls).toEqual([
    ['emulator.list', { worktree: 'id:folder:other' }, undefined],
    ['emulator.list', { worktree: 'id:folder:fixture' }, undefined],
    [
      'emulator.launch',
      { worktree: 'id:folder:fixture', device: args.deviceId, package: 'org.example.app' },
      { preflightRuntimeId: 'fixture-host' }
    ],
    ['emulator.list', { worktree: 'id:folder:fixture' }, undefined],
    [
      'emulator.permissions',
      {
        worktree: 'id:folder:fixture',
        device: args.deviceId,
        op: 'grant',
        package: 'org.example.app',
        permission: 'android.permission.CAMERA'
      },
      { preflightRuntimeId: 'fixture-host' }
    ],
    ['emulator.list', { worktree: 'id:folder:fixture' }, undefined],
    [
      'emulator.logcat',
      {
        worktree: 'id:folder:fixture',
        device: args.deviceId,
        lines: 20,
        filters: ['org.example.app']
      },
      { preflightRuntimeId: 'fixture-host' }
    ]
  ])
})

it('uses the Windows provider’s semantic click without requesting foreground fallback', async () => {
  const { invoke } = await connect((method, params) => {
    if (method === 'computer.capabilities') {
      return {
        platform: 'win32',
        provider: 'orca-computer-use-windows',
        supports: { actions: { click: true }, input: { background: false } }
      }
    }
    expect(method).toBe('computer.click')
    expect(params).toEqual({
      app: 'Fixture',
      windowId: 3,
      elementIndex: 1,
      noScreenshot: true,
      restoreWindow: false
    })
    return { action: { path: 'accessibility', delivery: 'background' } }
  })
  const result = await invoke('desktop_click', {
    app: 'Fixture',
    windowId: 3,
    elementIndex: 1,
    restoreWindow: true
  })
  expect(result).toMatchObject({
    content: [{ text: '{"action":{"path":"accessibility","delivery":"background"}}' }]
  })
})

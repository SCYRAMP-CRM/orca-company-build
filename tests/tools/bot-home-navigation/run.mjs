// Run with Node after build:web. The first argument is an isolated orcad output directory
// containing orcad/ and runtimes/. An optional second argument selects a different Web build.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium, expect } from '@playwright/test'

const out = resolve(process.argv[2] ?? 'out')
const web = resolve(process.argv[3] ?? 'out/web')
const root = await mkdtemp(join(process.env.ORCA_TASK_TEMP || tmpdir(), 'bot-home-web-'))
const data = join(root, 'data')
const server = join(out, 'orcad')
const nodeHash = (await readFile(join(server, '.runtime-node'), 'utf8')).trim()
assert.match(nodeHash, /^[0-9a-f]{64}$/)
const runtime = join(
  out,
  'runtimes',
  `node-${nodeHash}`,
  process.platform === 'win32' ? 'node.exe' : 'bin/node'
)
const env = {
  HOME: root,
  USERPROFILE: root,
  ORCA_USER_DATA: data,
  ORCA_USER_DATA_PATH: data,
  APPDATA: join(root, 'Roaming'),
  LOCALAPPDATA: join(root, 'Local'),
  TMPDIR: root,
  TEMP: root,
  TMP: root,
  ORCA_BACKGROUND_LAUNCH: '1',
  ORCA_TELEMETRY_DISABLED: '1',
  PATH: process.env.PATH,
  CODEX_HOME: join(root, '.codex'),
  CLAUDE_CONFIG_DIR: join(root, '.claude')
}
for (const key of [
  'SystemRoot',
  'SystemDrive',
  'ComSpec',
  'PATHEXT',
  'WINDIR',
  'USERDOMAIN',
  'USERNAME',
  'COMPUTERNAME'
]) {
  if (process.env[key]) {
    env[key] = process.env[key]
  }
}
await Promise.all([data, env.APPDATA, env.LOCALAPPDATA].map((dir) => mkdir(dir)))
const host = spawn(
  runtime,
  [
    join(server, 'orcad-server.js'),
    '--bind',
    '127.0.0.1',
    '--port',
    '0',
    '--web-client-root',
    web,
    '--json'
  ],
  {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore']
  }
)
const ended = once(host, 'exit')
const deadline = setTimeout(() => host.kill(), 120000)
const stop = setInterval(() => {
  if (existsSync(join(root, 'stop'))) {
    host.kill()
  }
}, 1000)
let browser
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ORCA_TEST_CHROME
  })
  const lines = createInterface({ input: host.stdout })
  const [line] = await Promise.race([
    once(lines, 'line'),
    ended.then(() => {
      throw new Error('Private host exited before readiness')
    })
  ])
  const { pairing } = JSON.parse(line)
  const url = new URL(pairing.webClientUrl)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(pairing.scope, 'runtime')
  const width = Number(process.env.ORCA_TEST_WIDTH || 1366)
  const touch = width < 1000
  const context = await browser.newContext({
    viewport: { width, height: 840 },
    locale: 'en-US',
    isMobile: touch,
    hasTouch: touch,
    serviceWorkers: 'block'
  })
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort()
  )
  await context.routeWebSocket('**/*', (socket) =>
    new URL(socket.url()).host === url.host ? socket.connectToServer() : socket.close()
  )
  if (touch) {
    await context.addInitScript((dp) => {
      window.__orcaWebViewInjected = true
      window.__orcaWebViewActions = true
      window.__orcaWidthDp = dp
      window.ReactNativeWebView = { postMessage: () => {} }
      window.addEventListener('load', () => window.dispatchEvent(new Event('orca-web-view-ready')))
    }, width)
  }
  const page = await context.newPage()
  await page.addLocatorHandler(page.getByRole('dialog').filter({ hasText: 'Tip' }).first(), () =>
    page.keyboard.press('Escape')
  )
  const press = (element) => (touch ? element.tap() : element.click())
  const call = (method, params) =>
    page.evaluate(
      async (args) => {
        const response = await window.api.runtime.call(args)
        if (!response.ok) {
          throw new Error(`${args.method} refused`)
        }
        return response.result
      },
      { method, params }
    )
  const button = (name) => page.getByRole('button', { name, exact: true })
  const toggle = button('Toggle sidebar')
  const name = 'Cedar'
  const entry = page
    .locator('[data-bot-sidebar-entry]')
    .filter({ has: page.getByText(name, { exact: true }) })
  async function list() {
    if (width <= 700 && !(await entry.isVisible())) {
      await press(toggle.first())
    }
    await expect(entry).toBeVisible({ timeout: 15000 })
  }
  const selected = (id) =>
    page.locator(`[data-native-chat-composer-scope="agent-session:${id}"]:visible`)
  await page.goto(url.href).catch(() => {
    throw new Error('Could not open the private Web client')
  })
  await expect(toggle.first()).toBeVisible({ timeout: 25000 })
  await expect.poll(async () => (await call('agents.access.get')).role).toBe('owner')
  // Defer the greeting and never take over work. No first turn or provider needed.
  const { bot } = await call('bots.create', { name, agent: 'codex', takingOver: true })
  const botId = bot.id
  const worktree = `id:folder:${bot.folderWorkspaceId}`
  const { sessionId: side } = await call('bots.session.start', { botId })
  await call('session.tabs.activate', { worktree, tabId: `agent-session:${side}` })
  const home = async () =>
    (await call('bots.list')).bots.find((item) => item.id === botId).chatSessionId
  const tabs = () => call('session.tabs.list', { worktree })
  await page.reload()
  await expect(toggle.first()).toBeVisible({ timeout: 25000 })
  await page.keyboard.press('Escape')
  if (touch) {
    await expect(page.locator('html')).toHaveAttribute(
      'data-orca-window',
      width < 600 ? 'narrow' : 'wide'
    )
  }
  await list()
  await expect.poll(async () => (await tabs()).activeTabId).toBe(`agent-session:${side}`)
  assert.equal(await home(), null)
  if (await button(`Unfold ${name}`).isVisible()) {
    await press(button(`Unfold ${name}`))
  }
  const row = entry.getByText(name, { exact: true })
  await expect(entry.locator('[data-bot-sidebar-chat=""]')).toBeVisible()
  await press(row)
  await expect.poll(home, { timeout: 15000 }).toBeTruthy()
  const id = await home()
  assert.notEqual(id, side)
  await expect(
    selected(id),
    'The name must select Home over the previously active ordinary tab'
  ).toBeVisible({ timeout: 10000 })
  const rows = (await tabs()).tabs.filter((t) => t.sessionId)
  assert.equal(rows.length, 2)
  assert.equal(rows.find((t) => t.isPinned)?.sessionId, id)
  await list()
  const sideRow = entry.locator(`[data-bot-sidebar-chat="${side}"]`)
  await press(sideRow)
  await expect(selected(side)).toBeVisible()
  await list()
  await press(button(`Fold ${name}`))
  await expect(sideRow).toHaveCount(0)
  await press(row)
  await expect(selected(id)).toBeVisible()
  assert.equal(await home(), id)
  await list()
  await press(button(`Unfold ${name}`))
  // Return through the tab bar so the explicit Home row gets a separate gesture.
  const closeList = button('Close chat list')
  if (await closeList.isVisible()) {
    await press(closeList)
  }
  await press(page.getByRole('button', { name: /, Side chat:/ }).first())
  await expect(selected(side)).toBeVisible()
  await list()
  const homeRow = entry.locator(`[data-bot-sidebar-chat="${id}"]`)
  await press(homeRow)
  await expect(selected(id)).toBeVisible()
  if (touch) {
    // The WebView list can scroll the next target under the last tap.
    await press(sideRow)
    await expect(selected(side)).toBeVisible()
    await press(homeRow)
    await expect(selected(id)).toBeVisible()
  }
  await sideRow.press('Enter')
  await expect(selected(side)).toBeVisible()
  await homeRow.press('Space')
  await expect(selected(id)).toBeVisible()
  assert.equal(await home(), id)
  console.log(
    'Verified expanded and folded name, pinned primary, side and explicit Home row',
    width
  )
} finally {
  clearInterval(stop)
  clearTimeout(deadline)
  host.kill()
  await Promise.all([browser?.close(), ended])
}

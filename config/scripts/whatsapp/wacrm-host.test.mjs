import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'vitest'
import {
  STATUS_PATH,
  createGate,
  createSupervisor,
  identityAllowed,
  missingSettings,
  ownCookiesOnly,
  parseEnvFile
} from './wacrm-host.mjs'

const cleanups = []
afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()()
  }
})

const listen = async (server) => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  cleanups.push(() => new Promise((done) => (server.closeAllConnections(), server.close(done))))
  return server.address().port
}

const ask = (port, path, { method = 'GET', headers = {} } = {}) =>
  new Promise((done, failed) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = ''
      res.on('data', (part) => (body += part))
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', failed)
    req.end()
  })

const OWNER = 'owner@example.test'
const config = {
  publicOrigin: 'https://pc.example.test:16795',
  orcaOrigin: 'https://pc.example.test:16789'
}
const mine = { host: 'pc.example.test:16795', 'tailscale-user-login': OWNER }

async function gateOver(state) {
  const seen = []
  const app = createServer((req, res) => {
    seen.push(req)
    if (req.url === '/redirect') {
      res.writeHead(307, { Location: `http://127.0.0.1:${appConfig.appPort}/login` }).end()
      return
    }
    res.writeHead(200, {
      'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
      'X-Frame-Options': 'DENY',
      'Set-Cookie': ['sb-ref-auth-token=a; Path=/', '__Host-orca_dev_browser=x; Path=/; Secure']
    })
    res.end('app')
  })
  const appConfig = { ...config, appPort: await listen(app) }
  const port = await listen(
    createGate({ config: appConfig, allowLogins: [OWNER], status: () => ({ state, missing: [] }) })
  )
  return { port, seen }
}

test('admits only the public host name and the owner login', async () => {
  const { port } = await gateOver('ready')
  assert.equal((await ask(port, '/', { headers: mine })).status, 200)
  assert.equal((await ask(port, '/', { headers: { host: mine.host } })).status, 403)
  const stranger = { ...mine, 'tailscale-user-login': 'someone@example.test' }
  assert.equal((await ask(port, '/', { headers: stranger })).status, 403)
  assert.equal(
    (await ask(port, '/', { headers: { ...mine, host: 'pc.example.test' } })).status,
    403
  )
  assert.equal(
    identityAllowed(['Tailscale-User-Login', OWNER, 'tailscale-user-login', OWNER], [OWNER]),
    false
  )
})

test('gives wacrm its own cookies only, and lets it set only those', async () => {
  const { port, seen } = await gateOver('ready')
  const reply = await ask(port, '/', {
    headers: { ...mine, cookie: '__Host-orca_dev_browser=secret; sb-ref-auth-token=a; other=b' }
  })
  assert.equal(seen[0].headers.cookie, 'sb-ref-auth-token=a')
  assert.deepEqual(reply.headers['set-cookie'], ['sb-ref-auth-token=a; Path=/'])
  assert.equal(ownCookiesOnly('__Host-orca_dev_browser=secret'), undefined)
})

test('drops the host-wide HTTPS rule and lets only Orca Dev frame the app', async () => {
  const { port } = await gateOver('ready')
  const reply = await ask(port, '/', { headers: mine })
  assert.equal(reply.headers['strict-transport-security'], undefined)
  assert.equal(reply.headers['x-frame-options'], undefined)
  assert.equal(
    reply.headers['content-security-policy'],
    "frame-ancestors 'self' https://pc.example.test:16789"
  )
  const moved = await ask(port, '/redirect', { headers: mine })
  assert.equal(moved.headers.location, 'https://pc.example.test:16795/login')
})

test('refuses writes sent from another page on the same host', async () => {
  const { port } = await gateOver('ready')
  const post = (origin) =>
    ask(port, '/api/x', { method: 'POST', headers: { ...mine, ...(origin ? { origin } : {}) } })
  assert.equal((await post('https://pc.example.test:21470')).status, 403)
  assert.equal((await post(config.publicOrigin)).status, 200)
  assert.equal((await post(undefined)).status, 200)
})

test('tells Orca the state and shows a plain page until ready', async () => {
  const { port, seen } = await gateOver('needs-keys')
  const status = await ask(port, STATUS_PATH, { headers: mine })
  assert.equal(JSON.parse(status.body).state, 'needs-keys')
  assert.equal(status.headers['access-control-allow-origin'], config.orcaOrigin)
  const page = await ask(port, '/login', { headers: mine })
  assert.equal(page.status, 503)
  assert.match(page.body, /not set up yet/)
  assert.equal(seen.length, 0)
})

test('names empty settings without their values', () => {
  const values = parseEnvFile('# x\r\nNEXT_PUBLIC_SUPABASE_URL=\r\nENCRYPTION_KEY="abc"\n')
  assert.deepEqual(missingSettings(values), [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY'
  ])
  assert.equal(values.ENCRYPTION_KEY, 'abc')
})

// A stand-in for Next: "build" writes a BUILD_ID, "start" serves one page.
const FAKE_NEXT = `
const fs = require('node:fs'), http = require('node:http')
const [command] = process.argv.slice(2)
if (command === 'build') { fs.mkdirSync('.next', { recursive: true }); fs.writeFileSync('.next/BUILD_ID', '1'); fs.appendFileSync('builds', 'b') }
else http.createServer((_q, r) => r.end('app')).listen(Number(process.argv.at(-1)), '127.0.0.1')
`

test('waits for keys, then for the tables, then builds once and starts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wacrm-host-'))
  const appDir = join(root, 'app')
  mkdirSync(join(appDir, 'node_modules', 'next', 'dist', 'bin'), { recursive: true })
  writeFileSync(join(appDir, 'node_modules', 'next', 'dist', 'bin', 'next'), FAKE_NEXT)
  writeFileSync(join(appDir, '.env.local'), 'NEXT_PUBLIC_SUPABASE_URL=\n')
  let tables = false
  const database = await listen(
    createServer((_req, res) => {
      res.writeHead(tables ? 200 : 404).end(tables ? '[]' : '{"code":"PGRST205"}')
    })
  )
  const free = createServer()
  const appPort = await listen(free)
  await new Promise((done) => free.close(done))
  const log = []
  const supervisor = createSupervisor({
    config: { appDir, stateDir: root, appPort, minFreeCommitGiB: 0 },
    log: (line) => log.push(line)
  })
  cleanups.push(async () => {
    await supervisor.stop()
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  await supervisor.tick()
  assert.equal(supervisor.status().state, 'needs-keys')

  const settings = `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:${database}\nNEXT_PUBLIC_SUPABASE_ANON_KEY=a\nSUPABASE_SERVICE_ROLE_KEY=private-value\nENCRYPTION_KEY=e\n`
  writeFileSync(join(appDir, '.env.local'), settings)
  await supervisor.tick()
  assert.equal(supervisor.status().state, 'needs-database')

  tables = true
  writeFileSync(join(appDir, '.env.local'), `${settings}# tables applied\n`)
  await supervisor.tick()
  assert.equal(supervisor.status().state, 'ready', log.join('\n'))
  assert.equal(log.join('\n').includes('private-value'), false)
}, 60000)

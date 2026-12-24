// wacrm-host.mjs - runs wacrm (the WhatsApp app) for Orca Dev, on this PC only.
//
// Tailscale serve (tailnet only) -> this gate on 127.0.0.1:<listenPort> -> wacrm on 127.0.0.1:<appPort>.
// Orca Dev shows the gate's address inside its WhatsApp page.
//
// Why a gate and not wacrm directly: the gate's port shares a host name with Orca Dev and Build, and browsers share
// cookies between ports. So the gate passes wacrm only wacrm's own `sb-` cookies, lets wacrm set only those, drops
// wacrm's two-year HTTPS-only header (it would cover every port of the host), lets only Orca Dev frame it, refuses
// writes sent from any other origin, and admits only the owner's Tailscale login.
//
// wacrm is built and started only once its settings file has the Supabase values. No value is ever printed or sent.
//
// Usage: node wacrm-host.mjs <config.json>      Stop: create <stateDir>/stop
import http from 'node:http'
import net from 'node:net'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const STATUS_PATH = '/__orca-whatsapp/status'
const REQUIRED = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'ENCRYPTION_KEY'
]
const OWN_COOKIE = /^sb-/

export function parseEnvFile(text) {
  const values = {}
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line)
    if (match) {
      values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  return values
}

export function missingSettings(values) {
  return REQUIRED.filter((name) => !values[name])
}

export function ownCookiesOnly(raw) {
  if (typeof raw !== 'string') {
    return undefined
  }
  const kept = raw
    .split(';')
    .map((part) => part.trim())
    .filter((part) => OWN_COOKIE.test(part))
  return kept.length ? kept.join('; ') : undefined
}

export function answerHeaders(headers, { publicOrigin, orcaOrigin, appPort }) {
  const out = { ...headers }
  delete out['strict-transport-security']
  delete out['x-frame-options']
  out['content-security-policy'] = `frame-ancestors 'self' ${orcaOrigin}`
  const cookies = [out['set-cookie'] ?? []].flat().filter((cookie) => OWN_COOKIE.test(cookie))
  if (cookies.length) {
    out['set-cookie'] = cookies
  } else {
    delete out['set-cookie']
  }
  if (typeof out.location === 'string') {
    out.location = out.location.replace(
      new RegExp(`^https?://(127\\.0\\.0\\.1|localhost):${appPort}`),
      publicOrigin
    )
  }
  return out
}

/** Writes are accepted from wacrm's own pages, or from programs, which send no Origin. */
export function writeAllowed(method, origin, publicOrigin) {
  return method === 'GET' || method === 'HEAD' || origin === undefined || origin === publicOrigin
}

export function identityAllowed(rawHeaders, allowLogins) {
  const found = []
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (rawHeaders[i].toLowerCase() === 'tailscale-user-login') {
      found.push(rawHeaders[i + 1].toLowerCase())
    }
  }
  return found.length === 1 && allowLogins.includes(found[0])
}

const PAGE_TEXT = {
  'needs-keys': 'WhatsApp is not set up yet: its Supabase settings are empty.',
  'needs-database': 'The Supabase project has no WhatsApp tables yet.',
  'no-database': 'The Supabase project cannot be reached with these settings.',
  'waiting-memory': 'WhatsApp is waiting for free memory on the PC.',
  preparing: 'WhatsApp is being prepared. This takes about a minute.',
  starting: 'WhatsApp is starting.',
  failed: 'WhatsApp could not start. Its log is on the PC.'
}

export function createGate({ config, allowLogins, status }) {
  const publicHost = new URL(config.publicOrigin).host
  const answer = (res, code, type, body, extra = {}) => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra })
    res.end(body)
  }
  const server = http.createServer((req, res) => {
    const local = req.headers.host === `127.0.0.1:${server.address().port}`
    if (local && req.url === '/__health') {
      return answer(res, 200, 'application/json', JSON.stringify(status()))
    }
    if (req.headers.host !== publicHost || !identityAllowed(req.rawHeaders, allowLogins)) {
      return answer(res, 403, 'text/plain', '')
    }
    const current = status()
    if (req.url.split('?', 1)[0] === STATUS_PATH) {
      return answer(res, 200, 'application/json', JSON.stringify(current), {
        'Access-Control-Allow-Origin': config.orcaOrigin,
        Vary: 'Origin'
      })
    }
    if (!writeAllowed(req.method, req.headers.origin, config.publicOrigin)) {
      return answer(res, 403, 'text/plain', '')
    }
    if (current.state !== 'ready') {
      const text = PAGE_TEXT[current.state] ?? PAGE_TEXT.starting
      return answer(
        res,
        503,
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WhatsApp</title><body style="margin:0;background:#161616;color:#acacac;font:14px system-ui;display:grid;place-items:center;height:100vh;text-align:center">${text}</body>`,
        { 'Content-Security-Policy': `frame-ancestors 'self' ${config.orcaOrigin}` }
      )
    }
    const headers = { ...req.headers, 'x-forwarded-host': publicHost, 'x-forwarded-proto': 'https' }
    const cookie = ownCookiesOnly(headers.cookie)
    if (cookie) {
      headers.cookie = cookie
    } else {
      delete headers.cookie
    }
    const upstream = http.request(
      { host: '127.0.0.1', port: config.appPort, method: req.method, path: req.url, headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, answerHeaders(up.headers, config))
        up.pipe(res)
      }
    )
    upstream.on('error', () => {
      if (res.headersSent) {
        res.destroy()
      } else {
        answer(res, 502, 'text/plain', '')
      }
    })
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  })
  // wacrm's live updates go straight from the browser to Supabase; nothing here needs a socket upgrade.
  server.on('upgrade', (_req, socket) => socket.destroy())
  server.on('clientError', (_error, socket) => socket.destroy())
  return server
}

/** Are the tables there? Asks the owner's own project, with its own key, for one row id. */
async function probeDatabase(values) {
  try {
    const url = new URL('/rest/v1/accounts?select=id&limit=1', values.NEXT_PUBLIC_SUPABASE_URL)
    const key = values.SUPABASE_SERVICE_ROLE_KEY
    const reply = await fetch(url, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000)
    })
    if (reply.ok) {
      return 'ok'
    }
    const body = await reply.text()
    return reply.status === 404 || /PGRST205|42P01/.test(body) ? 'needs-database' : 'no-database'
  } catch {
    return 'no-database'
  }
}

function freeCommitGiB() {
  return new Promise((done) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'],
      { timeout: 30000, windowsHide: true },
      (error, stdout) => done(error ? 0 : Number(stdout.trim()) / 1024 / 1024)
    )
  })
}

export function createSupervisor({ config, log }) {
  const envFile = join(config.appDir, '.env.local')
  const nextBin = join(config.appDir, 'node_modules', 'next', 'dist', 'bin', 'next')
  const stampFile = join(config.stateDir, 'build.stamp')
  let state = { state: 'starting', missing: [] }
  let child = null
  let generation = 0
  let seen = null
  let retryAt = 0
  let failures = 0

  function set(next, missing = []) {
    if (next !== state.state) {
      log(`state ${next}`)
    }
    state = { state: next, missing }
  }

  function run(args, logName) {
    const out = openSync(join(config.stateDir, logName), 'w')
    const env = {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      NODE_OPTIONS: '--max-old-space-size=3072'
    }
    const proc = spawn(process.execPath, [nextBin, ...args], {
      cwd: config.appDir,
      env,
      stdio: ['ignore', out, out],
      windowsHide: true
    })
    closeSync(out)
    return proc
  }

  function stopChild() {
    const proc = child
    child = null
    if (!proc || proc.exitCode !== null) {
      return Promise.resolve()
    }
    return new Promise((done) => {
      proc.once('exit', done)
      // The handle is ours and still running, so the pid cannot have been reused.
      execFile(
        'taskkill.exe',
        ['/T', '/F', '/PID', String(proc.pid)],
        { windowsHide: true },
        (error) => {
          if (error) {
            proc.kill()
          }
        }
      )
    })
  }

  function listening() {
    return new Promise((done) => {
      const probe = net.connect(config.appPort, '127.0.0.1')
      const finish = (ok) => {
        probe.destroy()
        done(ok)
      }
      probe.once('connect', () => finish(true))
      probe.once('error', () => finish(false))
      probe.setTimeout(1000, () => finish(false))
    })
  }

  function fail(reason) {
    log(`failed: ${reason}`)
    failures += 1
    retryAt = Date.now() + Math.min(failures, 10) * 60000
    set('failed')
  }

  async function bringUp(values, mine) {
    const database = await probeDatabase(values)
    if (mine !== generation) {
      return
    }
    if (database !== 'ok') {
      retryAt = Date.now() + 60000
      return set(database)
    }
    // Public values are compiled into the pages, so a new value or new code needs a new build.
    const head = await new Promise((done) =>
      execFile('git', ['-C', config.appDir, 'rev-parse', 'HEAD'], { windowsHide: true }, (e, out) =>
        done(e ? '' : out.trim())
      )
    )
    const publicValues = Object.keys(values)
      .filter((name) => name.startsWith('NEXT_PUBLIC_'))
      .sort()
      .map((name) => `${name}=${values[name]}`)
    const stamp = createHash('sha256')
      .update([head, ...publicValues].join('\n'))
      .digest('hex')
    const built =
      existsSync(join(config.appDir, '.next', 'BUILD_ID')) &&
      existsSync(stampFile) &&
      readFileSync(stampFile, 'utf8') === stamp
    if (!built) {
      const free = await freeCommitGiB()
      if (mine !== generation) {
        return
      }
      if (free < config.minFreeCommitGiB) {
        retryAt = Date.now() + 60000
        return set('waiting-memory')
      }
      set('preparing')
      rmSync(stampFile, { force: true })
      child = run(['build'], 'build.log')
      const proc = child
      const code = await new Promise((done) => proc.once('exit', done))
      if (mine !== generation) {
        return
      }
      child = null
      if (code !== 0) {
        return fail('the build did not pass (build.log)')
      }
      writeFileSync(stampFile, stamp)
    }
    if (await listening()) {
      return fail(`port ${config.appPort} is already in use`)
    }
    set('starting')
    child = run(['start', '-H', '127.0.0.1', '-p', String(config.appPort)], 'app.log')
    const proc = child
    proc.once('exit', () => {
      if (mine === generation && child === proc) {
        child = null
        fail('wacrm stopped (app.log)')
      }
    })
    for (let i = 0; i < 90 && mine === generation && child === proc; i += 1) {
      if (await listening()) {
        failures = 0
        return set('ready')
      }
      await new Promise((done) => setTimeout(done, 1000))
    }
    if (mine === generation && child === proc) {
      await stopChild()
      fail('wacrm did not answer in 90 seconds')
    }
  }

  let working = false
  async function tick() {
    if (working) {
      return
    }
    let stamp = 'none'
    try {
      const info = statSync(envFile)
      stamp = `${info.mtimeMs}:${info.size}`
    } catch {
      /* no settings file */
    }
    const changed = stamp !== seen
    if (!changed && !(retryAt && Date.now() >= retryAt)) {
      return
    }
    working = true
    try {
      seen = stamp
      retryAt = 0
      generation += 1
      await stopChild()
      const values = stamp === 'none' ? {} : parseEnvFile(readFileSync(envFile, 'utf8'))
      const missing = missingSettings(values)
      if (missing.length) {
        set('needs-keys', missing)
      } else {
        await bringUp(values, generation)
      }
    } catch (error) {
      fail(error.message)
    } finally {
      working = false
    }
  }

  return {
    status: () => state,
    tick,
    async stop() {
      generation += 1
      await stopChild()
    }
  }
}

function main(configFile) {
  const config = JSON.parse(readFileSync(configFile, 'utf8').replace(/^\uFEFF/, ''))
  mkdirSync(config.stateDir, { recursive: true })
  const logFile = join(config.stateDir, 'host.log')
  const log = (text) => appendFileSync(logFile, `${new Date().toISOString()} ${text}\n`)
  const allowLogins = (config.allowLogins ?? []).map((login) => login.toLowerCase())
  if (!allowLogins.length) {
    throw new Error('config.allowLogins must name at least one Tailscale login')
  }
  const stopFile = join(config.stateDir, 'stop')
  rmSync(stopFile, { force: true })
  const supervisor = createSupervisor({ config, log })
  const server = createGate({ config, allowLogins, status: supervisor.status })
  server.on('error', (error) => {
    log(`listen failed: ${error.code ?? error.message}`)
    process.exit(1)
  })
  server.listen(config.listenPort, '127.0.0.1', () => {
    writeFileSync(
      join(config.stateDir, 'host.pid.json'),
      JSON.stringify({
        pid: process.pid,
        started: new Date(Date.now() - process.uptime() * 1000).toISOString()
      })
    )
    log(`gate ready on 127.0.0.1:${config.listenPort}`)
    void supervisor.tick()
    // A look at one local file; nothing is asked of any network service unless it changed or a retry is due.
    const timer = setInterval(() => {
      if (existsSync(stopFile)) {
        clearInterval(timer)
        void supervisor.stop().then(() => {
          log('stopped')
          process.exit(0)
        })
        return
      }
      void supervisor.tick()
    }, 3000)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2])
}

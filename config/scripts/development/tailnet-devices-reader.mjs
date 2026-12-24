import { execFile, spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const endpoint = '/orca-devices'
const port = 17996
const script = import.meta.filename
const support = join(process.env.LOCALAPPDATA ?? '', 'OrcaBrowserWin', 'support')
const projection = new URL(
  '../../../src/shared/tailscale/online-tailscale-devices.ts',
  import.meta.url
)

async function setup() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) {
    throw new Error('This compatibility reader requires the Windows Orca host.')
  }
  const [{ evaluateRequest, loadConfig, createRateLimiter }, { onlineTailscaleDevices }] =
    await Promise.all([
      import(pathToFileURL(join(support, 'bootstrap', 'orca-connect.mjs')).href),
      import(projection.href)
    ])
  const base = loadConfig(join(support, 'bootstrap', 'config-build.json'))
  const release = JSON.parse(
    await readFile(join(support, 'release', 'browser-update.config.json'), 'utf8')
  )
  const ownerLogin = release.ownerLogin?.toLowerCase()
  if (!ownerLogin || !ownerLogin.includes('@') || !base.allowedHost.endsWith(':16787')) {
    throw new Error('Owner or tailnet host configuration is unavailable.')
  }
  const hostname = base.allowedHost.slice(0, -':16787'.length)
  const policies = new Map(
    [16787, 16789].map((httpsPort) => {
      const allowedHost = `${hostname}:${httpsPort}`
      return [
        allowedHost,
        {
          ...base,
          paths: [endpoint],
          allowedHost,
          expectedOrigin: `https://${allowedHost}`,
          requireIdentityHeader: true,
          allowLogins: [ownerLogin]
        }
      ]
    })
  )
  const limiter = createRateLimiter({ globalPerMinute: 30, loginPerMinute: 15, now: Date.now })
  return { evaluateRequest, onlineTailscaleDevices, policies, limiter }
}

async function readDevices(onlineTailscaleDevices) {
  const result = await exec(
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe'),
    ['status', '--json'],
    {
      windowsHide: true,
      shell: false,
      timeout: 8_000,
      maxBuffer: 2 * 1024 * 1024
    }
  )
  return onlineTailscaleDevices(JSON.parse(result.stdout))
}

function send(response, status, body) {
  const bytes = Buffer.from(JSON.stringify(body))
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    Connection: 'close'
  })
  response.end(bytes)
}

async function serve() {
  const { evaluateRequest, onlineTailscaleDevices, policies, limiter } = await setup()
  const server = createServer({ maxHeaderSize: 8 * 1024 }, (request, response) => {
    const policy = policies.get(request.headers.host)
    const verdict = policy && evaluateRequest(request, policy)
    if (!verdict?.ok) {
      send(response, verdict?.status ?? 421, { error: 'unavailable' })
      return
    }
    const rate = limiter.allow(verdict.login.toLowerCase())
    if (!rate.ok) {
      send(response, 429, { error: 'rate_limited' })
      return
    }
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > 16) {
        request.destroy()
      } else {
        chunks.push(chunk)
      }
    })
    request.on('end', () => {
      if (response.destroyed) {
        return
      }
      if (Buffer.concat(chunks).toString('utf8') !== '{}') {
        send(response, 400, { error: 'bad_request' })
        return
      }
      void readDevices(onlineTailscaleDevices)
        .then((devices) => send(response, 200, { devices }))
        .catch(() => send(response, 503, { error: 'unavailable' }))
    })
  })
  server.requestTimeout = 10_000
  server.headersTimeout = 5_000
  server.maxConnections = 16
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  if (server.address()?.address !== '127.0.0.1') {
    server.close()
    throw new Error('Reader refused a non-loopback address.')
  }
  process.stdout.write(`devices reader ready on 127.0.0.1:${port}\n`)
}

const mode = process.argv[2]
if (mode === '--start') {
  await setup()
  const child = spawn(process.execPath, [script, '--serve'], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, ORCA_BACKGROUND_LAUNCH: '1' }
  })
  child.unref()
  process.stdout.write(`started devices reader pid ${child.pid}\n`)
} else if (mode === '--probe') {
  const { onlineTailscaleDevices } = await setup()
  const devices = await readDevices(onlineTailscaleDevices)
  process.stdout.write(
    `${JSON.stringify({
      count: devices.length,
      hostCount: devices.filter((device) => device.isOrcaHost).length
    })}\n`
  )
} else if (mode === '--verify-local') {
  const { policies } = await setup()
  const allowedHost = [...policies.keys()][0]
  const statusFor = (login) =>
    new Promise((resolve, reject) => {
      const request = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: endpoint,
          method: 'POST',
          headers: {
            Host: allowedHost,
            Origin: `https://${allowedHost}`,
            'Sec-Fetch-Site': 'same-origin',
            'Content-Type': 'application/json',
            'Content-Length': 2,
            ...(login ? { 'Tailscale-User-Login': login } : {})
          }
        },
        (response) => {
          response.resume()
          response.on('end', () => resolve(response.statusCode))
        }
      )
      request.on('error', reject)
      request.end('{}')
    })
  const unverified = await statusFor()
  const nonOwner = await statusFor('someone-else@example.com')
  if (unverified !== 401 || nonOwner !== 403) {
    throw new Error(
      `Reader accepted an unverified or non-owner request: ${unverified}, ${nonOwner}`
    )
  }
  process.stdout.write('Unverified and non-owner requests refused (401, 403).\n')
} else if (mode === '--verify-https') {
  const { policies } = await setup()
  for (const allowedHost of [...policies.keys()].filter(
    (host) => !process.argv[3] || host.endsWith(`:${process.argv[3]}`)
  )) {
    const rejected = await fetch(`https://${allowedHost}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })
    if (rejected.status !== 403) {
      throw new Error(
        `${allowedHost} accepted a request without the same-origin proof: ${rejected.status}`
      )
    }
    const response = await fetch(`https://${allowedHost}${endpoint}`, {
      method: 'POST',
      headers: {
        Origin: `https://${allowedHost}`,
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/json'
      },
      body: '{}'
    })
    if (!response.ok) {
      throw new Error(`${allowedHost} refused the owner request: ${response.status}`)
    }
    const result = await response.json()
    if (
      !Array.isArray(result.devices) ||
      result.devices.some(
        (device) =>
          !device ||
          typeof device.name !== 'string' ||
          typeof device.os !== 'string' ||
          typeof device.isOrcaHost !== 'boolean' ||
          Object.keys(device).length !== 3
      )
    ) {
      throw new Error(`${allowedHost} returned an invalid device projection.`)
    }
    process.stdout.write(
      `${allowedHost}: ${result.devices.length} online, ${result.devices.filter((device) => device.isOrcaHost).length} Orca host\n`
    )
  }
} else if (mode === '--serve') {
  await serve()
} else {
  throw new Error('Use --probe, --start, or --serve.')
}

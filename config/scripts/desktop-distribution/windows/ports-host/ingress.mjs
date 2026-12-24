import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { get } from 'node:https'
import { createConnection } from 'node:net'
import { connect, TLSSocket, createSecureContext, checkServerIdentity } from 'node:tls'
import { duplexPair } from 'node:stream'
import { join } from 'node:path'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { canonical, digest, ensure } from './backup.mjs'

export function validateRoute(origin, table) {
  const { host } = origin
  const paths = table.Web?.[host]?.Handlers
  ensure(
    table.TCP?.['16787']?.HTTPS === true &&
      !table.AllowFunnel?.[host] &&
      paths?.['/']?.Proxy === 'http://127.0.0.1:16788',
    'unexpected-route'
  )
  for (const [key, handler] of Object.entries(paths)) {
    if (
      key === '/' ||
      key === '/web-index.html' ||
      key.startsWith('/assets') ||
      key.startsWith('/ws')
    ) {
      ensure(handler.Proxy === 'http://127.0.0.1:16788', 'unexpected-route')
    }
  }
}

// A real TLS handshake over a duplex pair tests the chain and key before profile startup.
async function verifyCertificate(origin, config) {
  const pem = await canonical(config.certificate)
  const key = await canonical(config.privateKey)
  const context = createSecureContext({
    cert: await readFile(pem),
    key: await readFile(key),
    minVersion: 'TLSv1.2'
  })
  const [left, right] = duplexPair()
  const server = new TLSSocket(left, { isServer: true, secureContext: context })
  server.on('error', () => right.destroy())
  const client = connect({
    socket: right,
    host: origin.hostname,
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2'
  })
  const timer = setTimeout(() => client.destroy(new Error('handshake-timeout')), 8000)
  try {
    await once(client, 'secureConnect')
    ensure(
      client.authorized && !checkServerIdentity(origin.hostname, client.getPeerCertificate()),
      'certificate-mismatch'
    )
    return { ORCA_WINDOWS_SERVE_CERT: pem, ORCA_WINDOWS_SERVE_KEY: key }
  } finally {
    clearTimeout(timer)
    client.destroy()
    server.destroy()
    left.destroy()
    right.destroy()
  }
}

export async function preflight(config) {
  const origin = new URL(config.origin)
  ensure(
    origin.protocol === 'https:' &&
      config.origin === origin.origin &&
      origin.port &&
      !origin.username &&
      !origin.password,
    'invalid-origin'
  )
  if (origin.hostname === '127.0.0.1') {
    ensure(
      Number(origin.port) >= 1024 && Number(origin.port) === config.backendPort,
      'incorrect-port'
    )
    return verifyCertificate(origin, config)
  }
  ensure(
    /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(origin.hostname) &&
      origin.port === '16787' &&
      config.backendPort === 16787 &&
      !config.certificate &&
      !config.privateKey,
    'unsupported-ingress'
  )
  const exe = await canonical(join(process.env.ProgramFiles, 'Tailscale', 'tailscale.exe'))
  const { stdout } = await promisify(execFile)(exe, ['serve', 'status', '--json'], {
    windowsHide: true,
    timeout: 8000
  })
  validateRoute(origin, JSON.parse(stdout))
  const conn = connect({
    host: origin.hostname,
    servername: origin.hostname,
    port: 16787,
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true
  })
  const timer = setTimeout(() => conn.destroy(new Error('handshake-timeout')), 8000)
  try {
    await once(conn, 'secureConnect')
    ensure(conn.authorized, 'ingress-refused')
  } finally {
    clearTimeout(timer)
    conn.destroy()
  }
  return {}
}

export async function verifyServed(origin, web) {
  for (const route of ['web-index.html', 'assets/orca-ports-v1.html']) {
    const expected = await digest(join(web, route))
    await new Promise((resolve, reject) => {
      const req = get(
        `${origin}/${route}`,
        { agent: false, signal: AbortSignal.timeout(10000), rejectUnauthorized: true },
        (res) => {
          const h = createHash('sha256')
          res.on('data', (data) => h.update(data))
          res.on('error', reject)
          res.on('end', () => {
            if (res.statusCode !== 200 || h.digest('hex') !== expected) {
              reject(new Error('unexpected-web-payload'))
            } else {
              resolve()
            }
          })
        }
      )
      req.on('error', reject)
    })
  }
}

export async function ensurePortReleased(port) {
  const connection = createConnection({ host: '127.0.0.1', port })
  const timer = setTimeout(() => connection.destroy(new Error('local-port-timeout')), 2500)
  try {
    await once(connection, 'connect')
    throw new Error('backend-port-busy')
  } catch (error) {
    if (error.code !== 'ECONNREFUSED') {
      throw error
    }
  } finally {
    clearTimeout(timer)
    connection.destroy()
  }
}

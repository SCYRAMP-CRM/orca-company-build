import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, toNamespacedPath } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'
import { backup, canonical, digest, ensure, inside, inventory, verifyPayload } from './backup.mjs'
import { preflight, verifyServed, ensurePortReleased } from './ingress.mjs'

const root = import.meta.dirname
const web = join(dirname(root), 'web')
const require = createRequire(import.meta.url)
const log = (event, details = {}) =>
  process.stdout.write(`${JSON.stringify({ event, ...details })}\n`)
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
let reason = 'preflight'
let stopping = false
let child
let failed = false
let previousLock
function stop() {
  stopping = true
  if (child?.connected) {
    child.send('stop', () => {})
  }
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
process.once('disconnect', stop)
async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

function spawnHost(config, profile, options, probe = false) {
  const args = [
    root,
    `--user-data-dir=${profile}`,
    '--disable-background-networking',
    '--no-first-run'
  ]
  if (probe) {
    args.push('--check-display')
  } else {
    args.push(
      '--serve',
      '--serve-json',
      '--serve-bind',
      '127.0.0.1',
      '--serve-port',
      String(config.backendPort),
      '--serve-refuse-public',
      '--serve-no-pairing'
    )
  }
  const env = {
    ...process.env,
    ORCA_WINDOWS_PREVIEW_SUPERVISED: '1',
    ORCA_BACKGROUND_LAUNCH: '1',
    ORCA_USER_DATA: profile,
    ORCA_USER_DATA_PATH: profile,
    ORCA_DEV_USER_DATA_PATH: profile,
    ORCA_SERVE_USER_DATA_PATH: profile
  }
  for (const k of Object.keys(env)) {
    if (
      /^(?:ORCA_E2E_|ORCA_WINDOWS_SERVE_|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|NODE_EXTRA_CA_CERTS)/i.test(
        k
      )
    ) {
      delete env[k]
    }
  }
  Object.assign(env, options)
  return spawn(config.electron, args, {
    env,
    windowsHide: true,
    cwd: root,
    stdio: ['ignore', 'pipe', 'ignore', 'ipc']
  })
}
async function probeDisplay(config) {
  const dir = await mkdtemp(join(config.backupRoot, '.display-'))
  try {
    const probe = spawnHost(config, dir, {}, true)
    probe.stdout.resume()
    const result = await Promise.race([once(probe, 'exit'), wait(30000, null, { ref: false })])
    if (!result) {
      probe.kill()
      await once(probe, 'exit')
    }
    ensure(result?.[0] === 0, 'display-unavailable')
  } finally {
    ensure(inside(config.backupRoot, dir), 'display-root')
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function validate(config) {
  ensure(
    process.platform === 'win32' &&
      process.arch === 'x64' &&
      !process.env.NODE_OPTIONS &&
      process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0',
    'invalid-platform'
  )
  reason = 'runtime'
  const file = join(root, 'payload.json')
  ensure((await digest(file)) === config.manifestSha256, 'manifest-pin')
  const manifest = await readJson(file)
  ensure(
    manifest.source === config.source &&
      manifest.version === 1 &&
      manifest.node === (await digest(process.execPath)),
    'unexpected-release'
  )
  await verifyPayload(root, manifest.files)
  ensure(JSON.stringify(await inventory(web)) === JSON.stringify(manifest.web), 'web-mismatch')
  config.electron = await canonical(config.electron)
  ensure(
    config.electron.toLowerCase().endsWith('\\electron.exe') &&
      JSON.stringify(await inventory(dirname(config.electron))) ===
        JSON.stringify(manifest.electron),
    'electron-mismatch'
  )
  reason = 'secure-endpoint'
  const tls = await preflight(config)
  await ensurePortReleased(config.backendPort)
  reason = 'profile'
  config.profile = await canonical(config.profile, true)
  config.backupRoot = await canonical(config.backupRoot, true)
  for (const folder of [config.profile, config.backupRoot]) {
    ensure(!inside(dirname(root), folder) && !inside(folder, dirname(root)), 'deployment-overlap')
  }
  ensure(
    !inside(config.profile, config.backupRoot) && !inside(config.backupRoot, config.profile),
    'backup-location'
  )
  for (const file of Object.values(tls)) {
    ensure(
      !inside(config.profile, file) && !inside(config.backupRoot, file),
      'certificate-location'
    )
  }
  const runtime = require('./runtime.cjs')
  const security = require('./orca_windows_security.node')
  for (const path of [
    config.profile,
    config.backupRoot,
    ...(tls.ORCA_WINDOWS_SERVE_KEY ? [tls.ORCA_WINDOWS_SERVE_KEY] : [])
  ]) {
    ensure(
      !runtime.findPrivateDaclViolation(
        security.getDaclAces(toNamespacedPath(path)),
        security.currentUserSid()
      ),
      'unsafe-profile-permissions'
    )
  }
  const data = await canonical(join(config.profile, 'orca-data.json'))
  ensure(Array.isArray((await readJson(data))?.bots), 'unexpected-profile')
  const identity = join(config.profile, 'orca-host-instance.json')
  if (existsSync(identity)) {
    const marker = await readJson(await canonical(identity))
    const expected = process.env.ORCA_INSTANCE_ID?.trim()
    ensure(
      marker.v === 1 &&
        !marker.rotating &&
        (!expected || marker.instanceId === hash(`orca-host-instance\0${expected}`)),
      'host-rotation'
    )
  } else {
    ensure(!process.env.ORCA_INSTANCE_ID, 'missing-host-marker')
  }
  const pin = () => {
    const key = runtime.readProfileRuntimePublicKey(config.profile)
    ensure(key && hash(key) === config.hostKeySha256, 'unexpected-host')
  }
  pin()
  const lockPath = join(config.profile, 'orcad.lock')
  if (existsSync(lockPath)) {
    const held = await readJson(lockPath)
    ensure(
      previousLock && held.pid === previousLock.pid && held.nonce === previousLock.nonce,
      'in-use'
    )
  }
  reason = 'display'
  await probeDisplay(config)
  reason = 'backup'
  let lost = false
  const lock = runtime.acquireOrcadInstanceLock(config.profile, {
    enforcePrivateDataRoot: false,
    onExclusivityLost: () => {
      lost = true
    }
  })
  try {
    pin()
    const name = await backup(
      config.profile,
      config.backupRoot,
      config.hostKeySha256,
      config.source
    )
    pin()
    reason = 'secure-endpoint'
    const checked = await preflight(config)
    await ensurePortReleased(config.backendPort)
    ensure(
      !lost &&
        JSON.stringify(checked) === JSON.stringify(tls) &&
        (await readJson(lockPath)).nonce === lock.record.nonce,
      'changed-preflight'
    )
    log('backup-verified', { name })
  } finally {
    lock.release({ keepUnexpectedExit: true })
  }
  return { runtime, pin, tls, lockPath }
}
async function run(config) {
  const { runtime, pin, tls, lockPath } = await validate(config)
  if (stopping) {
    return
  }
  reason = 'child-start'
  const proc = spawnHost(config, config.profile, tls)
  child = proc
  const ended = once(proc, 'exit').then(([code, signal]) => ({ code, signal }))
  const ready = new Promise((resolve) => {
    createInterface({ input: proc.stdout }).on('line', (line) => {
      if (!line.startsWith('{')) {
        return
      }
      try {
        const v = JSON.parse(line)
        if (v.type === 'orca_server_ready') {
          resolve(v)
        }
      } catch {}
    })
  })
  try {
    const r = await Promise.race([ready, ended.then(() => null), wait(75000, null, { ref: false })])
    const scheme = tls.ORCA_WINDOWS_SERVE_CERT ? 'wss:' : 'ws:'
    ensure(r?.boundEndpoint && r.runtimeId && !r.pairing.available, 'no-protected-endpoint')
    const bound = new URL(r.boundEndpoint)
    ensure(
      bound.protocol === scheme &&
        bound.hostname === '127.0.0.1' &&
        +bound.port === config.backendPort,
      'incorrect-binding'
    )
    reason = 'child-verification'
    const owner = await readJson(lockPath)
    ensure(owner.pid === proc.pid && owner.role === 'desktop' && owner.nonce, 'lock-not-held')
    const client = new runtime.RuntimeClient(config.profile, 12000, null, null)
    const status = (await client.call('status.get')).result
    ensure(
      status.runtimeId === r.runtimeId && status.capabilities.includes('browser.screencast.v1'),
      'incompatible-runtime'
    )
    pin()
    await verifyServed(config.origin, web)
    const Socket = require('ws')
    const socket = new Socket(config.origin.replace('https:', 'wss:'), {
      origin: config.origin,
      handshakeTimeout: 10000,
      rejectUnauthorized: true,
      followRedirects: false
    })
    try {
      await once(socket, 'open')
    } finally {
      socket.terminate()
    }
    ensure(proc.exitCode === null && proc.signalCode === null && !stopping, 'lost-runtime')
    previousLock = owner
    log('ready', { pid: proc.pid, runtimeId: r.runtimeId, port: config.backendPort })
    const exit = await ended
    log('exit', exit)
    if (stopping) {
      ensure(exit.code === 0, 'unclean-stop')
    }
    return !stopping
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) {
      if (proc.connected) {
        proc.send('stop', () => {})
      }
      if (!(await Promise.race([ended, wait(30000, false, { ref: false })]))) {
        proc.kill()
        await ended
      }
    }
    child = undefined
  }
}
async function main() {
  const plan = await canonical(process.argv[2])
  const config = await readJson(plan)
  const monitor = setInterval(() => {
    if (!stopping && existsSync(`${plan}.stop`)) {
      stop()
    }
  }, 300)
  try {
    ensure(!existsSync(`${plan}.stop`), 'stop-pending')
    if ((await run(config)) && !stopping) {
      log('recovering')
      await wait(1800)
      if (!stopping && (await run(config))) {
        throw new Error('retry-exhausted')
      }
    }
  } finally {
    clearInterval(monitor)
  }
}
main()
  .catch((error) => {
    failed = true
    const code =
      typeof error?.code === 'string' && /^[A-Z0-9_]{2,60}$/.test(error.code)
        ? error.code
        : undefined
    const detail =
      typeof error?.message === 'string' && /^[a-z-]{2,60}$/.test(error.message)
        ? error.message
        : undefined
    log('refused', { stage: reason, code, detail })
  })
  .finally(() => {
    process.exitCode = failed ? 1 : 0
    if (process.connected) {
      process.disconnect()
    }
  })

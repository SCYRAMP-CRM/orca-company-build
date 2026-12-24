import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { createBuildGit } from './update-git.mjs'
import { startUpdateBroker } from './update-broker.mjs'

const loopback = '127.0.0.1'
const launcherRoot = import.meta.dirname
const repo = dirname(launcherRoot)
if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('This laptop Build requires Windows x64.')
}
const serverRoot = join(launcherRoot, 'out', 'orcad')
const webRoot = join(launcherRoot, 'out', 'web')
const stopFile = join(serverRoot, '.orcad-stop-request')
const arguments_ = parseArgs({
  options: {
    port: { type: 'string' },
    profile: { type: 'string' },
    'open-browser': { type: 'boolean' }
  }
}).values
let port = Number(arguments_.port)
if (!arguments_.profile || !Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('Run Start.cmd to select the laptop profile and loopback port.')
}

const withinRepo = (file) => {
  const base = process.platform === 'win32' ? repo.toLowerCase() : repo
  const target = process.platform === 'win32' ? file.toLowerCase() : file
  return target === base || target.startsWith(base + (process.platform === 'win32' ? '\\' : '/'))
}
if (withinRepo(await realpath(process.execPath))) {
  throw new Error('The update process must use the runtime prepared by Start.cmd.')
}

let child
let exitState
let stopping = false
let shuttingDown = false
let broker
let lease

async function runtimeNode() {
  const digest = (await readFile(join(serverRoot, '.runtime-node'), 'utf8')).trim()
  if (!/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error('The installed Build has an invalid runtime marker.')
  }
  const runtime = join(launcherRoot, 'out', 'runtimes', `node-${digest}`, 'node.exe')
  if (!(await stat(runtime)).isFile()) {
    throw new Error('The installed Build runtime is missing.')
  }
  return runtime
}

function exitWithChildFailure(result) {
  if (!shuttingDown && !stopping) {
    if (result.error || result.code !== 0) {
      process.exitCode = 1
      process.stderr.write(
        'Orca stopped before the supervisor exited. See the runtime output above.\n'
      )
    }
    broker.close()
    lease.close()
  }
}

async function launch(firstLaunch = false) {
  if (shuttingDown) {
    throw new Error('Orca is shutting down.')
  }
  const node = await runtimeNode()
  if (shuttingDown) {
    throw new Error('Orca is shutting down.')
  }
  child = spawn(
    node,
    [
      join(serverRoot, 'orcad-server.js'),
      '--json',
      '--bind',
      loopback,
      '--port',
      String(port),
      '--refuse-public',
      '--pairing-address',
      loopback,
      '--web-client-root',
      webRoot
    ],
    {
      cwd: launcherRoot,
      env: {
        ...process.env,
        ORCA_USER_DATA: arguments_.profile,
        ORCA_LAPTOP_UPDATE_PORT: String(broker.port),
        ORCA_LAPTOP_UPDATE_TOKEN: broker.token
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'inherit']
    }
  )
  const started = child
  const reader = createInterface({ input: started.stdout })
  const exited = new Promise((resolve) => {
    started.once('error', (error) => resolve({ error }))
    started.once('exit', (code, signal) => resolve({ code, signal }))
  })
  exitState = exited
  void exited.then((result) => {
    reader.close()
    exitWithChildFailure(result)
  })

  const ready = new Promise((resolve) => {
    reader.on('line', (line) => {
      try {
        const value = JSON.parse(line)
        if (value.type === 'orca_server_ready') {
          resolve(value)
        }
      } catch {
        // Only the readiness object is consumed.
      }
    })
  })
  const readiness = await Promise.race([ready, exited.then(() => null)])
  if (!readiness) {
    throw new Error('Orca exited before the laptop browser server was ready.')
  }
  const endpoint = new URL(readiness.boundEndpoint)
  if (endpoint.hostname !== loopback || !endpoint.port) {
    throw new Error('Orca did not start on a loopback address.')
  }
  port = Number(endpoint.port)
  const pairing = readiness.pairing?.webClientUrl
  const display = { type: 'orca_laptop_ready', port }
  if (firstLaunch && arguments_['open-browser'] && pairing) {
    const url = new URL(pairing)
    if (
      url.protocol === 'http:' &&
      url.hostname === loopback &&
      Number(url.port) === port &&
      url.pathname === '/web-index.html' &&
      url.hash.startsWith('#pairing=')
    ) {
      display.browser = url.href
    }
  }
  console.log(JSON.stringify(display))
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return
  }
  const requested = exitState
  stopping = true
  try {
    await writeFile(stopFile, '', { flag: 'wx' })
    let deadline
    try {
      const result = await Promise.race([
        requested,
        new Promise((resolve, reject) => {
          deadline = setTimeout(() => reject(new Error('Orca shutdown timed out.')), 45_000)
        })
      ])
      if (result.code !== 0 || result.signal || result.error) {
        throw new Error('Orca did not exit cleanly.')
      }
    } finally {
      clearTimeout(deadline)
      await rm(stopFile, { force: true })
    }
  } finally {
    stopping = false
  }
}

const checkoutKey = createHash('sha256')
  .update((await realpath(repo)).toLowerCase())
  .digest('hex')
lease = createServer((socket) => socket.destroy())
try {
  await new Promise((resolve, reject) => {
    lease.once('error', reject)
    lease.listen(`\\\\.\\pipe\\orca-company-update-${checkoutKey}`, () => {
      lease.removeListener('error', reject)
      resolve()
    })
  })
} catch (error) {
  if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
    throw new Error(
      'Orca is already running from this checkout. Stop that copy before starting another.'
    )
  }
  throw new Error('Could not reserve this checkout for Orca Company.')
}

async function shutdown() {
  if (shuttingDown) {
    return
  }
  shuttingDown = true
  broker?.close()
  lease?.close()
  try {
    await stop()
  } catch {
    process.exitCode = 1
    process.stderr.write('Orca did not shut down cleanly. See the runtime output above.\n')
  }
}
process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())

try {
  broker = await startUpdateBroker({
    git: createBuildGit(repo),
    runtime: { stop, restart: () => launch() }
  })
  await launch(true)
} catch (error) {
  broker?.close()
  await shutdown()
  process.exitCode = 1
  process.stderr.write(`${error.message}\n`)
}

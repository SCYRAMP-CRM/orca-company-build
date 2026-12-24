import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const endpoint = '/orca-update'
const commitPattern = /^[a-f0-9]{40}$/
const repository = 'https://github.com/SCYRAMP-CRM/orca-build.git'
const releaseRef = 'refs/remotes/origin/orca-build-release'
const readJson = async (path) => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))

async function main(configFile) {
  const config = await readJson(configFile)
  const { root, checkout, gitExe, ghExe, powershellExe, bootstrapConfig, port, ownerLogin } = config
  // Both set: Update downloads the published build. Unset: it compiles here, as before.
  const { artifactCli, artifactSource } = config
  if (
    process.platform !== 'win32' ||
    ![root, checkout, gitExe, ghExe, powershellExe, bootstrapConfig].every(
      (path) => typeof path === 'string' && isAbsolute(path)
    ) ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    typeof ownerLogin !== 'string' ||
    !ownerLogin.includes('@') ||
    (artifactCli !== undefined && !(isAbsolute(artifactCli) && typeof artifactSource === 'string'))
  ) {
    throw new Error('Invalid Windows Build update configuration')
  }
  const support = join(root, 'support')
  const { evaluateRequest, loadConfig } = await import(
    pathToFileURL(join(support, 'bootstrap', 'orca-connect.mjs')).href
  )
  const trustedRequestConfig = {
    ...loadConfig(bootstrapConfig),
    paths: [endpoint],
    requireIdentityHeader: true,
    allowLogins: [ownerLogin.toLowerCase()]
  }
  const credentialShellPath = ghExe.replaceAll('\\', '/').replaceAll("'", "'\\''")
  const runGit = async (...args) =>
    (
      await exec(
        gitExe,
        [
          '-c',
          'credential.helper=',
          '-c',
          `credential.helper=!'${credentialShellPath}' auth git-credential`,
          '-C',
          checkout,
          ...args
        ],
        {
          windowsHide: true,
          timeout: 120_000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
        }
      )
    ).stdout.trim()

  async function installed() {
    try {
      const manifest = await readJson(join(root, 'build-current', 'RELEASE.json'))
      return commitPattern.test(manifest.commit) ? manifest.commit : null
    } catch {
      try {
        const manifest = await readJson(join(support, 'run', 'build-web-release.json'))
        const index = await readFile(join(root, 'build', 'out', 'web', 'web-index.html'))
        const digest = createHash('sha256').update(index).digest('hex')
        return commitPattern.test(manifest.commit) && manifest.indexSha256 === digest
          ? manifest.commit
          : null
      } catch {
        return null
      }
    }
  }

  let latest = null
  let checking = null
  let lastChecked = 0
  let phase = 'idle'
  let message

  async function check() {
    if (checking) {
      return checking
    }
    if (Date.now() - lastChecked < 30_000 || phase === 'staging' || phase === 'restarting') {
      return
    }
    checking = (async () => {
      try {
        const listing = await runGit('ls-remote', repository, 'refs/heads/main')
        const [candidate] = listing.split(/\s+/)
        if (!commitPattern.test(candidate)) {
          throw new Error('Release branch did not resolve to a commit')
        }
        await runGit('fetch', '--no-tags', repository, `refs/heads/main:${releaseRef}`)
        if ((await runGit('rev-parse', releaseRef)) !== candidate) {
          throw new Error('The release branch changed during the check')
        }
        const manifest = JSON.parse(await runGit('show', `${candidate}:orca-build-release.json`))
        if (manifest.schema !== 1 || !commitPattern.test(manifest.sourceCommit)) {
          throw new Error('Invalid Orca Build release manifest')
        }
        await runGit('merge-base', '--is-ancestor', manifest.sourceCommit, candidate)
        const active = await installed()
        if (active) {
          await runGit('merge-base', '--is-ancestor', active, candidate)
        }
        latest = candidate
        phase = 'idle'
        message = undefined
      } catch (error) {
        console.error('Release check failed', error.code ?? error.message)
        latest = null
        phase = 'failed'
        message = 'Could not verify a release from GitHub.'
      } finally {
        lastChecked = Date.now()
      }
    })().finally(() => {
      checking = null
    })
    return checking
  }

  async function runUpdate(action, commit) {
    const args = [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(support, 'release', 'update-build.ps1'),
      '-Action',
      action,
      // A rollback without a commit returns to the version that was running before.
      ...(commit ? ['-Commit', commit] : []),
      '-Source',
      checkout,
      '-Mode',
      'backend',
      '-Execute'
    ]
    if (action === 'stage') {
      args.push('-Backend', 'build')
    } else {
      args.push('-PreserveDaemon')
    }
    try {
      const { stdout } = await exec(powershellExe, args, {
        windowsHide: true,
        timeout: 60 * 60 * 1_000,
        maxBuffer: 2 * 1024 * 1024
      })
      process.stdout.write(stdout)
    } catch (error) {
      process.stderr.write(error.stdout ?? '')
      process.stderr.write(error.stderr ?? '')
      throw error
    }
  }

  const runArtifact = (...args) =>
    exec(process.execPath, [artifactCli, ...args], {
      windowsHide: true,
      timeout: 30 * 60 * 1_000,
      maxBuffer: 2 * 1024 * 1024
    })

  /** False when this commit was published without a prebuilt release, so it still has to be compiled. */
  async function download(commit) {
    if (!artifactCli) {
      return false
    }
    try {
      const { stdout } = await runArtifact(
        'install',
        '--from',
        artifactSource,
        '--commit',
        commit,
        '--releases',
        join(root, 'build-releases')
      )
      process.stdout.write(stdout)
      return true
    } catch (error) {
      // Only "nothing was published" may fall back. A damaged download stops the update.
      if (error.code === 3) {
        return false
      }
      process.stderr.write(error.stderr ?? '')
      throw error
    }
  }

  /** A downloaded build is checked again where it now runs; a mismatch puts the previous version back. */
  async function confirmInstalled() {
    const releaseDir = join(root, 'build-current')
    if (!artifactCli || !existsSync(join(releaseDir, 'release-manifest.json'))) {
      return
    }
    try {
      await runArtifact('verify', '--release', releaseDir)
    } catch (error) {
      await runUpdate('rollback')
      throw Object.assign(error, { code: 5 })
    }
  }

  async function install(commit) {
    phase = 'staging'
    message = 'Preparing the release. Orca remains available during this step.'
    try {
      if (!(await download(commit))) {
        await runUpdate('stage', commit)
      }
      phase = 'restarting'
      message = 'Restarting the shared Orca server.'
      await runUpdate('publish', commit)
      await confirmInstalled()
      if ((await installed()) !== commit) {
        throw new Error('The active release does not match the requested revision')
      }
      phase = 'idle'
      message = 'Build is up to date.'
    } catch (error) {
      console.error('Release installation failed', error.code ?? error.message)
      phase = 'failed'
      // update-build.ps1 exits 5 after it has put the previous version back.
      message =
        error.code === 5
          ? 'The update failed. Build is back on the previous version.'
          : 'The update failed. See the Build update log on the server.'
    }
  }

  function send(res, status, value) {
    res.writeHead(status, {
      'Content-Type': typeof value === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    })
    res.end(typeof value === 'string' ? value : JSON.stringify(value))
  }

  const server = createServer(async (req, res) => {
    const [path, query] = (req.url ?? '').split('?')
    const { method, headers, rawHeaders } = req
    const permission = evaluateRequest(
      { method, headers, rawHeaders, url: path },
      trustedRequestConfig
    )
    if (!permission.ok) {
      send(res, permission.status, 'Build updates unavailable')
      return
    }

    try {
      const chunks = []
      for await (const chunk of req) {
        chunks.push(chunk)
      }
      const params = new URLSearchParams(query)
      const action = params.get('action')
      let body
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        send(res, 400, 'Invalid request')
        return
      }
      if (!body || Array.isArray(body) || typeof body !== 'object' || Object.keys(body).length) {
        send(res, 400, 'Invalid request')
        return
      }
      const current = await installed()
      if (action === 'check') {
        await check()
      } else if (action === 'apply') {
        if (
          checking ||
          !latest ||
          params.get('commit') !== latest ||
          latest === current ||
          Date.now() - lastChecked > 10 * 60_000 ||
          phase === 'staging' ||
          phase === 'restarting'
        ) {
          send(res, 409, 'Check for updates to refresh the available release')
          return
        }
        void install(latest)
      } else if (action !== 'status') {
        send(res, 400, 'Invalid request')
        return
      }
      send(res, 200, { current, latest, phase, message })
    } catch {
      if (!res.headersSent && !res.destroyed) {
        send(res, 500, 'Build update request failed')
      }
    }
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Orca Build update service listening on 127.0.0.1:${port}`)
    void check()
    setInterval(() => void check(), 5 * 60_000).unref()
  })
  server.requestTimeout = 15_000
  server.headersTimeout = 10_000
}

main(process.argv[2]).catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

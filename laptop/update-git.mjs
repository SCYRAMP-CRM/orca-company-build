import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { promisify } from 'node:util'

export const buildOrigin = 'https://github.com/SCYRAMP-CRM/orca-company-build.git'
export const buildBranch = 'main'
export const commitPattern = /^[a-f0-9]{40}$/

export class BuildUpdateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'BuildUpdateError'
  }
}

const exec = promisify(execFile)
const branchRef = `refs/heads/${buildBranch}`
const networkOptions = ['-c', 'credential.helper=', '-c', 'http.followRedirects=false']

export function createBuildGit(repo, { origin = buildOrigin } = {}) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
  for (const variable of [
    'GIT_DIR',
    'GIT_COMMON_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_NAMESPACE',
    'GIT_CONFIG_PARAMETERS',
    'GIT_CONFIG_COUNT'
  ]) {
    delete env[variable]
  }

  async function git(args, timeout = 15_000) {
    const { stdout } = await exec('git', ['-C', repo, ...args], {
      env,
      windowsHide: true,
      timeout,
      maxBuffer: 1024 * 1024
    })
    return stdout.trim()
  }

  async function head() {
    const result = await git(['rev-parse', '--verify', 'HEAD'])
    if (!commitPattern.test(result)) {
      throw new BuildUpdateError('Could not identify the installed Git revision.')
    }
    return result
  }

  async function assertCheckout(expected) {
    let root
    let branch
    let configuredOrigin
    try {
      root = await realpath(await git(['rev-parse', '--show-toplevel']))
      branch = await git(['symbolic-ref', '--quiet', 'HEAD'])
      configuredOrigin = await git(['remote', 'get-url', 'origin'])
    } catch {
      throw new BuildUpdateError('Open Orca Company from a Git checkout on the main branch.')
    }
    if (root !== (await realpath(repo)) || branch !== branchRef) {
      throw new BuildUpdateError('Open Orca Company from a Git checkout on the main branch.')
    }
    if (configuredOrigin !== origin && `${configuredOrigin}.git` !== origin) {
      throw new BuildUpdateError('The checkout must use the Orca Company GitHub remote.')
    }
    for (const ref of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD']) {
      const active = await git(['rev-parse', '--verify', ref]).catch(() => null)
      if (active) {
        throw new BuildUpdateError('Finish the active Git operation before updating.')
      }
    }
    if (await git(['status', '--porcelain', '--untracked-files=normal'])) {
      throw new BuildUpdateError('The Build checkout has local changes. Save them before updating.')
    }
    const current = await head()
    if (expected !== undefined && current !== expected) {
      throw new BuildUpdateError('The installed revision changed. Check for updates again.')
    }
    return current
  }

  async function check() {
    const current = await assertCheckout()
    let remote
    try {
      remote = await git([
        ...networkOptions,
        'ls-remote',
        '--exit-code',
        '--refs',
        origin,
        branchRef
      ])
    } catch {
      throw new BuildUpdateError(
        'Could not check Orca Company on GitHub. Check your connection and try again.'
      )
    }
    const [latest, ref] = remote.split(/\s+/)
    if (ref !== branchRef || !commitPattern.test(latest)) {
      throw new BuildUpdateError('GitHub did not report a valid Orca Company revision.')
    }
    return { current, latest }
  }

  async function fetchChecked(checked) {
    const { current, latest } = checked
    await assertCheckout(current)
    const tempRef = `refs/orca/laptop-update/${randomUUID()}`
    try {
      try {
        await git(
          [
            ...networkOptions,
            'fetch',
            '--no-tags',
            '--no-write-fetch-head',
            origin,
            `${branchRef}:${tempRef}`
          ],
          10 * 60_000
        )
      } catch {
        throw new BuildUpdateError('Could not download Orca Company from GitHub.')
      }
      if ((await git(['rev-parse', '--verify', tempRef])) !== latest) {
        throw new BuildUpdateError('GitHub has a different build now. Check for updates again.')
      }
      try {
        await git(['merge-base', '--is-ancestor', current, latest])
      } catch {
        throw new BuildUpdateError('Git cannot fast-forward this checkout to the new Build.')
      }
      let release
      try {
        release = JSON.parse(await git(['show', `${latest}:laptop/RELEASE.json`]))
        const digest = await git(['show', `${latest}:laptop/out/orcad/.runtime-node`])
        if (!/^[a-f0-9]{64}$/.test(digest)) {
          throw new BuildUpdateError('The downloaded Build has an invalid runtime marker.')
        }
        await git(['cat-file', '-e', `${latest}:laptop/out/orcad/orcad-server.js`])
        await git(['cat-file', '-e', `${latest}:laptop/out/web/web-index.html`])
        await git(['cat-file', '-e', `${latest}:laptop/out/runtimes/node-${digest}/node.exe`])
      } catch {
        throw new BuildUpdateError('This GitHub revision does not contain a complete laptop Build.')
      }
      if (release.platform !== 'win32-x64') {
        throw new BuildUpdateError(
          'This GitHub revision does not support the Windows x64 launcher.'
        )
      }
      await assertCheckout(current)
    } finally {
      await git(['update-ref', '-d', tempRef]).catch(() => {})
    }
  }

  async function fastForward({ current, latest }) {
    await assertCheckout(current)
    try {
      await git(['merge', '--ff-only', '--no-edit', latest], 120_000)
    } catch {
      throw new BuildUpdateError(
        'Git could not update the Build checkout. Check the checkout before restarting Orca.'
      )
    }
    if ((await head()) !== latest) {
      throw new BuildUpdateError(
        'Git stopped on a different revision. Check the checkout before restarting Orca.'
      )
    }
  }

  return { head, assertCheckout, check, fetchChecked, fastForward }
}

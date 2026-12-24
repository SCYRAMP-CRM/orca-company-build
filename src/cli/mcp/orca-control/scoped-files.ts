import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/orca-session-address-prefix'
import { sanitizeAgentSessionAttachmentName } from '../../../shared/agent-session/agent-session-attachments'
import { isLocalExecutionHost } from '../../../shared/execution-host/execution-host'
import { readNodeFileHandleWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import type { OrchestrationPartyLocationResult } from '../../../shared/orchestration/orchestration-caller-status'
import type { RuntimeTerminalShow } from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { RuntimeWorktreeRecord } from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import type { LocalFile } from '../../slack/slack-action-files'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireOrchestrationCaller, type ControlCaller } from './control-caller'

const ATTACHMENT_BYTE_LIMIT = 20 * 1024 * 1024
const ATTACHMENT_BATCH_BYTE_LIMIT = 50 * 1024 * 1024
const TEXT_BYTE_LIMIT = 256 * 1024

const unavailable = () =>
  new RuntimeClientError(
    'permission_denied',
    'Files must be in the calling session’s local Orca workspace.'
  )

export async function callerWorkspaceRoot(
  client: RuntimeClient,
  caller: ControlCaller
): Promise<string> {
  const terminal = requireOrchestrationCaller(caller, client)
  let workspace: string
  if (caller.sessionId) {
    const { result } = await client.call<OrchestrationPartyLocationResult>(
      'orchestration.partyLocation',
      {
        address: `${ORCA_SESSION_ADDRESS_PREFIX}${caller.sessionId}`
      }
    )
    if (result.location?.kind !== 'chat' || result.location.sessionId !== caller.sessionId) {
      throw unavailable()
    }
    workspace = result.location.worktreeId
  } else {
    const { result } = await client.call<{ terminal: RuntimeTerminalShow }>('terminal.show', {
      terminal
    })
    workspace = result.terminal.worktreeId
  }
  const { result } = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
    worktree: /^(?:folder|path|worktree):/.test(workspace) ? workspace : `id:${workspace}`,
    matchFolderWorkspaces: true
  })
  if (!isLocalExecutionHost(result.worktree.hostId) || !isAbsolute(result.worktree.path)) {
    throw unavailable()
  }
  const root = await realpath(result.worktree.path)
  if (!(await lstat(root)).isDirectory()) {
    throw unavailable()
  }
  return root
}

function withinWorkspace(root: string, target: string): boolean {
  const path = relative(root, target)
  return Boolean(path && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

export async function resolveScopedControlPath(root: string, input: string) {
  if (input === '-') {
    throw new RuntimeClientError('invalid_argument', 'Supply inline text or a workspace file path.')
  }
  const windowsPath = input.replace(/^[a-z]:[/\\]/i, '')
  if (
    !input ||
    input.includes('\0') ||
    (process.platform === 'win32' && windowsPath.includes(':'))
  ) {
    throw unavailable()
  }
  const requested = resolve(root, input)
  if (!withinWorkspace(root, requested)) {
    throw unavailable()
  }
  const canonical = await realpath(requested)
  if (!withinWorkspace(root, canonical)) {
    throw unavailable()
  }
  return { requested, canonical }
}

export async function readScopedControlFile(
  root: string,
  input: string,
  maxBytes: number,
  checkCanonical?: (path: string) => void
) {
  const { requested, canonical } = await resolveScopedControlPath(root, input)
  checkCanonical?.(canonical)
  const expected = await lstat(canonical)
  if (!expected.isFile() || expected.nlink !== 1) {
    throw unavailable()
  }
  const flags =
    constants.O_RDONLY |
    (process.platform === 'win32' ? 0 : constants.O_NONBLOCK | constants.O_NOFOLLOW)
  const handle = await open(canonical, flags)
  try {
    const opened = await handle.stat()
    const current = await lstat(await realpath(requested))
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.dev !== expected.dev ||
      opened.ino !== expected.ino ||
      opened.ino !== current.ino ||
      opened.dev !== current.dev ||
      (await realpath(requested)) !== canonical
    ) {
      throw unavailable()
    }
    return (await readNodeFileHandleWithinLimit(handle, maxBytes, { regularFileOnly: true })).buffer
  } finally {
    await handle.close()
  }
}

export async function readControlText(
  client: RuntimeClient,
  caller: ControlCaller,
  path: string,
  root?: string
): Promise<string> {
  const buffer = await readScopedControlFile(
    root ?? (await callerWorkspaceRoot(client, caller)),
    path,
    TEXT_BYTE_LIMIT
  )
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  if (!text.trim()) {
    throw new RuntimeClientError('invalid_argument', 'The workspace file contains no text.')
  }
  return text
}

export async function withControlFiles<T>(
  client: RuntimeClient,
  caller: ControlCaller,
  paths: readonly string[] | undefined,
  run: (files: LocalFile[]) => Promise<T>,
  root?: string
): Promise<T> {
  if (!paths?.length) {
    return run([])
  }
  const workspace = root ?? (await callerWorkspaceRoot(client, caller))
  const directory = await mkdtemp(join(tmpdir(), 'orca-control-files-'))
  const stagedPaths: { file: string; directory: string }[] = []
  try {
    let sizeLeft = ATTACHMENT_BATCH_BYTE_LIMIT
    const files: LocalFile[] = []
    for (const path of paths) {
      const bytes = await readScopedControlFile(
        workspace,
        path,
        Math.min(ATTACHMENT_BYTE_LIMIT, sizeLeft)
      )
      const name = sanitizeAgentSessionAttachmentName(basename(path))
      const containing = join(directory, String(files.length))
      await mkdir(containing)
      const staged = join(containing, name)
      stagedPaths.push({ file: staged, directory: containing })
      await writeFile(staged, bytes, { flag: 'wx', mode: 0o600 })
      files.push({ path: staged, name, size: bytes.length })
      sizeLeft -= bytes.length
    }
    return await run(files)
  } finally {
    for (const staged of stagedPaths) {
      await unlink(staged.file).catch(() => {})
      await rmdir(staged.directory).catch(() => {})
    }
    await rmdir(directory).catch(() => {})
  }
}

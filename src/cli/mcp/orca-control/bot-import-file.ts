import { lstat, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { BotImportedFrom } from '../../../shared/bots/bot-import'
import { redactBotText } from '../../../shared/bots/bot-text-scan'
import { decodeInputText } from '../../arguments/flag-or-stdin-payload'
import { botImportReadRefusal } from '../../bots/bot-import-read-refusal'
import { RuntimeClientError } from '../../runtime/connection/types'
import { readScopedControlFile, resolveScopedControlPath } from './scoped-files'

const IMPORT_READ_LIMIT = 512 * 1024
const IMPORT_ENTRY_LIMIT = 512

function importPath(path: string): string {
  return /^~[/\\]/.test(path) ? resolve(homedir(), path.slice(2)) : path
}

function refuseFile(): never {
  throw new RuntimeClientError(
    'permission_denied',
    'Choose a readable file or folder from the owner-selected import source.'
  )
}

async function readImportFile(root: string, path: string) {
  if (botImportReadRefusal(path)) {
    refuseFile()
  }
  const bytes = await readScopedControlFile(root, path, IMPORT_READ_LIMIT, (canonical) => {
    if (botImportReadRefusal(canonical)) {
      refuseFile()
    }
  })
  if (
    bytes.includes(0) &&
    !bytes.subarray(0, 2).equals(Buffer.from([0xff, 0xfe])) &&
    !bytes.subarray(0, 2).equals(Buffer.from([0xfe, 0xff]))
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Only text files are supported by the import reader.'
    )
  }
  return { kind: 'text', ...redactBotText(decodeInputText(bytes, basename(path))) }
}

export async function readBotImportFile(
  from: Pick<BotImportedFrom, 'path' | 'files'>,
  input: string
) {
  const source = importPath(from.path)
  if (!isAbsolute(source) || botImportReadRefusal(source)) {
    refuseFile()
  }
  const sourceInfo = await lstat(source)
  if (sourceInfo.isSymbolicLink()) {
    refuseFile()
  }
  const root = await realpath(source)
  const requested = resolve(sourceInfo.isDirectory() ? source : dirname(source), importPath(input))
  if (!sourceInfo.isDirectory() || from.files?.some((file) => importPath(file) === requested)) {
    const chosen =
      requested === source || from.files?.some((file) => importPath(file) === requested)
    if (!chosen || (await lstat(requested)).isSymbolicLink()) {
      refuseFile()
    }
    return readImportFile(await realpath(dirname(requested)), requested)
  }
  const sourceRelative = relative(source, requested)
  const entry = sourceRelative ? await resolveScopedControlPath(root, sourceRelative) : null
  const canonical = entry?.canonical ?? root
  if (botImportReadRefusal(requested) || botImportReadRefusal(canonical)) {
    refuseFile()
  }
  if (!(await lstat(canonical)).isDirectory()) {
    return readImportFile(root, canonical)
  }
  const entries = (await readdir(canonical, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name)
  )
  if ((await realpath(requested)) !== canonical) {
    refuseFile()
  }
  return {
    kind: 'directory',
    entries: entries.slice(0, IMPORT_ENTRY_LIMIT).map((entry) => ({
      name: entry.name,
      directory: entry.isDirectory(),
      readable:
        !entry.isSymbolicLink() &&
        (entry.isDirectory() || entry.isFile()) &&
        !botImportReadRefusal(join(canonical, entry.name))
    })),
    truncated: entries.length > IMPORT_ENTRY_LIMIT
  }
}

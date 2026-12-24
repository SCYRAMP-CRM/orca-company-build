// Async reads and OAuth commits for a bot's sealed tool credentials, off the main event loop.
import { readFile, rm } from 'node:fs/promises'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import type { BotToolServer } from '../../shared/bot-tools'
import { inCredentialFileOrder, stageCredentialFile } from '../credentials/credential-file-io'
import { announceBotToolCredentialsEnded } from './bot-tool-credential-ended'
import {
  type Entry,
  parseStoredFile,
  refuseUnsealedSecrets,
  sealEntry,
  serializeStoredFile,
  type Stored,
  type StoredFile
} from './bot-tool-credential-envelope'
import {
  botToolCredentialsPath,
  botToolCredentialsTransaction,
  type BotToolCredential,
  type BotToolCredentialsReader,
  type BotToolOAuthEntry,
  type BotToolOAuthRecord
} from './bot-tool-credentials'
import { announceIfShownChanged } from './bot-tool-sign-in-changed'
import { BotToolOAuthRecordSchema } from './tool-oauth/bot-tool-oauth-record'

async function readFileTextAsync(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

const entryOf = (stored: Stored, id: string): Entry | null =>
  Object.hasOwn(stored, id) ? stored[id]!.entry : null

function credentialOf(entry: Entry | null): BotToolCredential | null {
  if (!entry || entry.kind === 'oauth') {
    return null
  }
  return {
    url: entry.url,
    ...(entry.kind === 'source' ? { source: entry.source } : {}),
    headers: { ...entry.headers }
  }
}

function oauthOf(entry: Entry | null): BotToolOAuthEntry | null {
  if (entry?.kind !== 'oauth') {
    return null
  }
  const record = BotToolOAuthRecordSchema.safeParse(entry.record)
  return {
    url: entry.url,
    grant: entry.grant,
    revision: entry.revision,
    record: record.success ? record.data : { resource: entry.url }
  }
}

function readerFor(stored: Stored): BotToolCredentialsReader {
  const entry = (id: string) => entryOf(stored, id)
  return {
    credential: (id) => credentialOf(entry(id)),
    oauth: (id) => oauthOf(entry(id)),
    unreadable: (id) => Object.hasOwn(stored, id) && entry(id) === null,
    has: (id) => Object.hasOwn(stored, id)
  }
}

const EMPTY_READER: BotToolCredentialsReader = readerFor({})

/**
 * Async `botToolCredentialsReader`: reads the store off the event loop; entries still open lazily.
 * When `servers` is passed and none names a credential, reads nothing.
 */
export async function readBotToolCredentialsReader(
  folder: string,
  servers?: readonly BotToolServer[]
): Promise<BotToolCredentialsReader> {
  if (servers && !servers.some((server) => 'url' in server && server.credential)) {
    return EMPTY_READER
  }
  const text = await readFileTextAsync(botToolCredentialsPath(folder))
  return readerFor(parseStoredFile(folder, text).stored)
}

function publishAsync(folder: string, expected: string | null, next: StoredFile): Promise<boolean> {
  const path = botToolCredentialsPath(folder)
  const serialized = serializeStoredFile(next)
  return inCredentialFileOrder(path, async () => {
    const unchanged = async () => (await readFileTextAsync(path)) === expected
    if (serialized === null) {
      if (!(await unchanged())) {
        return false
      }
      await rm(path, { force: true })
      return true
    }
    let published = false
    await stageCredentialFile(path, serialized, {
      durable: true,
      createDirectory: true,
      shouldPublish: async () => (published = await unchanged())
    })
    return published
  })
}

/** Inside a bot's tool transaction, seal legacy headers and drop only readable, displaced values. */
export async function changeBotToolCredentialsAsync(
  folder: string,
  added: ReadonlyMap<string, BotToolCredential>,
  removed: ReadonlySet<string> = new Set()
): Promise<BotToolOAuthEntry[]> {
  if (!added.size && !removed.size) {
    return []
  }
  refuseUnsealedSecrets([...added.values()].some((value) => Object.keys(value.headers).length > 0))
  const text = await readFileTextAsync(botToolCredentialsPath(folder))
  const file = parseStoredFile(folder, text)
  const ended: string[] = []
  const dropped: BotToolOAuthEntry[] = []
  for (const id of removed) {
    const entry = entryOf(file.stored, id)
    if (!entry) {
      continue
    }
    const oauth = oauthOf(entry)
    if (oauth) {
      dropped.push(oauth)
    }
    ended.push(id)
    delete file.stored[id]
  }
  for (const [id, value] of added) {
    if (entryOf(file.stored, id)?.kind === 'oauth') {
      throw new BotFailureError('toolSignInManaged')
    }
    const { url, headers, source } = value
    file.stored[id] = sealEntry(
      folder,
      id,
      source ? { kind: 'source', source, url, headers } : { kind: 'headers', url, headers }
    )
  }
  if ((added.size || ended.length) && !(await publishAsync(folder, text, file))) {
    throw new BotFailureError('toolCredentialsRaced')
  }
  announceBotToolCredentialsEnded(folder, ended)
  return dropped
}

/** Async `commitBotToolOAuth`: reads and publishes off the event loop inside the folder's transaction. */
export async function commitBotToolOAuthAsync(
  folder: string,
  id: string,
  change: (
    current: BotToolOAuthEntry | null
  ) => { url: string; grant: number; record: BotToolOAuthRecord } | null | undefined,
  {
    statusOnly = false,
    replaceUnreadable = false
  }: { statusOnly?: boolean; replaceUnreadable?: boolean } = {}
): Promise<BotToolOAuthEntry | null | undefined> {
  const text = await readFileTextAsync(botToolCredentialsPath(folder))
  const file = parseStoredFile(folder, text)
  const stored = file.stored
  const existing = entryOf(stored, id)
  if (Object.hasOwn(file.unparsedEnvelopes, id)) {
    return undefined
  }
  const unreadable = existing === null && Object.hasOwn(stored, id)
  // Only an entry stored under `id` that doesn't open here (a reset keychain) is replaced.
  if (replaceUnreadable ? !unreadable : unreadable) {
    return undefined
  }
  if (existing && existing.kind !== 'oauth') {
    throw new BotFailureError('toolSignInManaged')
  }
  const current = oauthOf(existing)
  const next = change(current)
  if (next === undefined) {
    return undefined
  }
  const revision = (current?.revision ?? 0) + (statusOnly && current ? 0 : 1)
  if (next === null) {
    if (!Object.hasOwn(stored, id)) {
      return undefined
    }
    delete stored[id]
  } else {
    const record = BotToolOAuthRecordSchema.parse(next.record)
    refuseUnsealedSecrets(Boolean(record.tokens || record.client?.client_secret))
    stored[id] = sealEntry(folder, id, {
      kind: 'oauth',
      url: next.url,
      grant: next.grant,
      revision,
      record
    })
  }
  if (!(await publishAsync(folder, text, file))) {
    return undefined
  }
  if (current && (next === null || next.grant !== current.grant || next.url !== current.url)) {
    announceBotToolCredentialsEnded(folder, [id])
  }
  announceIfShownChanged(folder, current, next)
  return next === null ? null : { ...next, revision }
}

/** Async `forgetBotToolCredentials`, serialized in the folder's transaction and file order. */
export function forgetBotToolCredentialsAsync(folder: string): Promise<BotToolOAuthEntry[]> {
  return botToolCredentialsTransaction(folder, () => {
    const path = botToolCredentialsPath(folder)
    return inCredentialFileOrder(path, async () => {
      let ids: string[] = []
      let entries: BotToolOAuthEntry[] = []
      try {
        const stored = parseStoredFile(folder, await readFileTextAsync(path)).stored
        ids = Object.keys(stored)
        entries = Object.values(stored).flatMap((slot) => {
          const read = oauthOf(slot.entry)
          return read ? [read] : []
        })
      } catch {
        // An unreadable file still goes; there's nothing in it to revoke.
      }
      await rm(path, { force: true })
      announceBotToolCredentialsEnded(folder, ids)
      return entries
    })
  })
}

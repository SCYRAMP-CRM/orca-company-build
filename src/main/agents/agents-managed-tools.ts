import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { BotToolServerSchema } from '../../shared/bot-tools'
import {
  botToolCredentialsTransaction,
  newBotToolCredentialId,
  type BotToolCredential
} from '../bots/bot-tool-credentials'
import {
  changeBotToolCredentialsAsync,
  readBotToolCredentialsReader
} from '../bots/bot-tool-credentials-async'
import { botToolEntryExtras } from '../bots/bot-tool-entry-extras'
import { botToolsPath } from '../bots/bot-tools-path'
import { advanceBotToolsEpoch } from '../bots/bot-tools-revision'
import { credentialsOf, readBotToolConfig } from '../bots/bot-tools-snapshot'
import { revokeBotToolSignIns } from '../bots/tool-oauth/bot-tool-oauth-revoke'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { HomeBoundaryDeps } from './agents-execution-boundary'
import { agentsServiceFor } from './agents-host'

/** Managed tools only add credential-free URLs. Keep unrelated servers and seal old inline headers. */
export function changeManagedBotTools(
  runtime: OrcaRuntimeService,
  folder: string,
  change: Parameters<HomeBoundaryDeps['changeTools']>[1]
): Promise<void> {
  return botToolCredentialsTransaction(folder, async () => {
    const snapshot = await readBotToolConfig(folder)
    const changed = change(snapshot.servers).map((server) => BotToolServerSchema.parse(server))
    const old = new Map(snapshot.file.servers.map((server) => [server.name, server]))
    const added = new Map<string, BotToolCredential>()
    const servers = changed.map((server) => {
      const extras = botToolEntryExtras(old.get(server.name))
      if (!('url' in server)) {
        return { ...extras, ...server }
      }
      const { headers, credential, ...rest } = server
      if (headers && Object.keys(headers).length) {
        const id = credential ?? newBotToolCredentialId()
        added.set(id, { url: server.url, headers })
        return { ...extras, ...rest, credential: id }
      }
      return { ...extras, ...rest, ...(credential ? { credential } : {}) }
    })
    const kept = credentialsOf(servers)
    const removed = new Set([...credentialsOf(snapshot.servers)].filter((id) => !kept.has(id)))
    const text = `${JSON.stringify({ ...snapshot.file, servers }, null, 2)}\n`
    if (snapshot.text === text && !added.size && !removed.size) {
      return
    }
    const replaced = new Map<string, BotToolCredential>()
    if (added.size) {
      const saved = await readBotToolCredentialsReader(folder)
      for (const id of added.keys()) {
        const current = saved.credential(id)
        if (current) {
          replaced.set(id, current)
        }
      }
    }
    await mkdir(dirname(botToolsPath(folder)), { recursive: true })
    const client = await agentsServiceFor(runtime)
    await changeBotToolCredentialsAsync(folder, added)
    try {
      if (!(await client.remote.publishTools(folder, snapshot.text, text))) {
        throw new Error('Tools changed while applying this agent. Try again.')
      }
    } catch (error) {
      const fresh = new Set([...added.keys()].filter((id) => !replaced.has(id)))
      await changeBotToolCredentialsAsync(folder, replaced, fresh)
      throw error
    }
    advanceBotToolsEpoch(folder)
    revokeBotToolSignIns(await changeBotToolCredentialsAsync(folder, new Map(), removed))
  })
}

import { botTarget, type BotRef } from '@/lib/bot-hosts'
import { createRuntimeRpcAbortError } from '@/runtime/rpc/calls/abortable-runtime-environment-call'
import { getRuntimeEnvironmentRegistration } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { agentReadAccess } from '../../../../shared/agents/agents-access-refresh'
import type { BotReadEntry } from './bot-host-read-entry'
import {
  callBotRpcWithAuthority,
  captureBotReadAuthority,
  sameBotReadAuthority
} from './bot-read-authority'

export function readBotEntry<T>(method: string, entry: BotReadEntry<T>, live: () => boolean) {
  if (method !== 'bots.chatTree') {
    return callBotRpcWithAuthority<never>(entry.bot, method, { botId: entry.bot.id })
  }
  return readChatTree(entry.bot, live, () => {
    if (live()) {
      entry.value = null
      entry.failure = null
      entry.landed = false
      entry.listeners.forEach((listener) => listener())
    }
  })
}

/** A fresh read must still belong to this mounted surface and the same pairing. */
async function readChatTree(bot: BotRef, live: () => boolean, clear: () => void) {
  const authority = captureBotReadAuthority(botTarget(bot))
  const registration = () =>
    authority.kind === 'environment'
      ? getRuntimeEnvironmentRegistration(authority.environmentId)
      : undefined
  const original = registration()
  const current = () =>
    live() &&
    registration() === original &&
    sameBotReadAuthority(authority, captureBotReadAuthority(botTarget(bot)))
  const waits = [150, 350, 750, 1500]
  for (let attempt = 0; ; attempt++) {
    try {
      const reply = await callBotRpcWithAuthority<never>(bot, 'bots.chatTree', { botId: bot.id })
      if (authority.kind !== 'environment-unavailable' && !current()) {
        throw createRuntimeRpcAbortError()
      }
      return reply
    } catch (error) {
      const access = agentReadAccess(error)
      if (access || !current()) {
        clear()
      }
      const wait = waits[attempt]
      if (access !== 'refreshing' || wait === undefined || !current()) {
        throw error
      }
      await new Promise<void>((resolve) => setTimeout(resolve, wait))
      if (!current()) {
        throw error
      }
    }
  }
}

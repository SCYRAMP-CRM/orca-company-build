import { toast } from 'sonner'
import type {
  AgentChatInstance,
  AgentsChatRpc,
  AgentsWhoami
} from '../../../../shared/agents/agents-contract'
import type { Bot } from '../../../../shared/bot-types'
import { folderIdOfSelector } from '../../../../shared/workspace/identity/workspace-scope'
import { botTarget, callBotRpc } from '@/lib/bot-hosts'
import { emitBotsChangedWindowEvent } from '@/lib/bots-changed-window-event'
import { watchChatOpenIntent } from '@/lib/agent-session/open/chat-open-intent'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { translate } from '@/i18n/i18n'
import { isDenied, toAgentsFailure } from '../agents/agents-api'
import { newRequestKey } from '../agents/agents-model'
import { openBotChatTabIn } from './bot-floor-chat-open'

const pending = new Set<string>()
type Attempt = { slot: string; key: string }

function failureMessage(error: unknown): string {
  const failure = toAgentsFailure(error)
  if (failure.code === 'unauthenticated') {
    return translate('agents.addHome.unbound', 'This device is not linked to an Agents account.')
  }
  if (isDenied(failure)) {
    return translate('agents.addHome.denied', 'Adding a Home requires current Agents owner access.')
  }
  if (failure.code === 'not_found') {
    return translate(
      'agents.addHome.registration',
      'Check the bot registration in Agents before adding a Home.'
    )
  }
  if (failure.rawCode === 'method_not_found') {
    return translate('agents.addHome.upgrade', 'This host needs an update to add a Home safely.')
  }
  return translate(
    'agents.addHome.retry',
    'Could not finish opening the new Home. Retry to resume this request.'
  )
}

// The house menu and the group menu must resume the same action, including after a lost reply
// and a reload. Storage holds only an opaque request key. No caller authority comes from it.
export async function addNumberedHome(bot: Bot, retry?: Attempt): Promise<boolean> {
  const scope = JSON.stringify([bot.hostId, bot.id])
  if (pending.has(scope)) {
    return false
  }
  if (!bot.chatSessionId) {
    toast.error(translate('agents.addHome.primary', 'Open the main Home before adding another.'))
    return false
  }
  pending.add(scope)
  const intent = watchChatOpenIntent()
  let attempt = retry
  try {
    const environment = runtimeTargetEnvironmentId(botTarget(bot))
    const revision = () => (environment ? getRuntimeEnvironmentRevision(environment) : undefined)
    const pin = { expectedEnvironmentPairingRevision: revision() }
    const identity = () => callBotRpc<AgentsWhoami>(bot, 'agents.whoami', undefined, pin)
    const who = await identity()
    if (!who.userId || !who.organizationId || who.role !== 'owner') {
      toast.error(failureMessage({ code: 'forbidden' }))
      return false
    }
    if (intent.moved() || revision() !== pin.expectedEnvironmentPairingRevision) {
      return false
    }
    const slot = `orca.addHome.v1.${JSON.stringify([
      bot.hostId,
      bot.id,
      bot.chatSessionId,
      bot.folderWorkspaceId,
      bot.agent,
      who.organizationId,
      who.userId
    ])}`
    const prior = window.sessionStorage.getItem(slot)
    if (retry && (slot !== retry.slot || prior !== retry.key)) {
      return false
    }
    const key = prior || newRequestKey()
    if (!prior) {
      window.sessionStorage.setItem(slot, key)
    }
    const request = { slot, key }
    attempt = request
    const input: AgentsChatRpc['agents.chat.addHome'][0] = {
      instanceId: bot.id,
      primaryChatId: bot.chatSessionId,
      primaryFolderId: bot.folderWorkspaceId,
      engine: bot.agent,
      expectedUserId: who.userId,
      expectedOrganizationId: who.organizationId,
      requestKey: key
    }
    const opened = await callBotRpc<AgentChatInstance>(bot, 'agents.chat.addHome', input, pin)
    const folder = opened.workspaceId ? folderIdOfSelector(opened.workspaceId) : null
    if (
      !folder ||
      folder === bot.folderWorkspaceId ||
      !opened.chatId ||
      opened.chatId === bot.chatSessionId ||
      opened.instanceId !== bot.id ||
      opened.role !== 'home' ||
      opened.main !== false ||
      !Number.isInteger(opened.ordinal) ||
      opened.ordinal < 2 ||
      !opened.persisted ||
      opened.floorId ||
      opened.leadChatId
    ) {
      throw new Error(translate('agents.addHome.invalid', 'Invalid Home'))
    }
    const current = await identity()
    if (
      current.userId !== who.userId ||
      current.organizationId !== who.organizationId ||
      current.role !== 'owner'
    ) {
      toast.error(failureMessage({ code: 'revoked' }))
      return false
    }
    if (intent.moved() || revision() !== pin.expectedEnvironmentPairingRevision) {
      return false
    }
    intent.stop()
    emitBotsChangedWindowEvent(bot.hostId, { botIds: [bot.id], kinds: ['chats'] })
    if (
      !(await openBotChatTabIn(bot, opened.chatId, folder, () => addNumberedHome(bot, request)))
    ) {
      return false
    }
    if (window.sessionStorage.getItem(slot) === key) {
      window.sessionStorage.removeItem(slot)
    }
    return true
  } catch (error) {
    const resume = attempt
    toast.error(
      failureMessage(error),
      resume && !isDenied(toAgentsFailure(error))
        ? {
            action: {
              label: translate('agents.parallel.retry', 'Retry opening'),
              onClick: () => void addNumberedHome(bot, resume)
            }
          }
        : undefined
    )
    return false
  } finally {
    intent.stop()
    pending.delete(scope)
  }
}

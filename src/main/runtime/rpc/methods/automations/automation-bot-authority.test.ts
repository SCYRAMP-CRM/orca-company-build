import { afterEach, expect, it, vi } from 'vitest'
import type { Automation } from '../../../../../shared/automations/automation-definition'
import * as botCaller from '../../../../bots/bot-of-caller'
import { botToolRelay } from '../../../../bots/tool-relay/bot-tool-relay'
import type { RuntimeStore } from '../../../construction/runtime-store-contract'
import { RuntimeAutomationController } from '../../../integrations/automations/runtime-automation-controller'
import type { RpcContext } from '../../core'
import { automationBotAuthority } from './automation-bot-authority'

afterEach(() => vi.restoreAllMocks())

it('does not delete an automation after its bot ownership changes or the calling bot grant is revoked', async () => {
  const bot = { id: 'first-bot' }
  const another = { id: 'second-bot' }
  const grant = await botToolRelay.kept.grant(bot.id, {}, async () => 'http://127.0.0.1', undefined)

  vi.spyOn(botCaller, 'botOfCaller').mockReturnValue(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The authorization uses just the bot ID.
    bot as ReturnType<typeof botCaller.botOfCaller>
  )

  const stored = new Map<string, Automation>([
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Controller reads and deletes use only the supplied fields.
    ['reminder', { id: 'reminder', bot: { botId: bot.id } } as Automation]
  ])
  const store = {
    listAutomations: () => [...stored.values()],
    deleteAutomation: (id: string) => {
      stored.delete(id)
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The controller only reads and deletes definitions in this test.
  const controller = new RuntimeAutomationController(store as unknown as RuntimeStore, {
    showRepo: () => {
      throw new Error('Unexpected repository read')
    },
    showManagedWorktree: () => {
      throw new Error('Unexpected workspace read')
    }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The focused RPC context supplies the caller identity, bot lookup and stored automation used by the authority.
  const context = {
    caller: { kind: 'local-cli' },
    orchestrationCaller: { kind: 'session', sessionId: 'bot-chat' },
    runtime: {
      bots: { enabled: () => true, list: () => [bot, another] },
      lookAround: { botOfLook: () => null },
      showAutomation: (id: string) => controller.show(id)
    }
  } as unknown as RpcContext

  try {
    vi.mocked(botCaller.botOfCaller).mockReturnValueOnce(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The guard needs only the resolved bot ID.
      another as ReturnType<typeof botCaller.botOfCaller>
    )
    expect(() => automationBotAuthority(grant.token, context)).toThrow(
      'does not belong to the calling session'
    )
    const authority = automationBotAuthority(grant.token, context)
    const beforeWrite = authority?.beforeWrite('reminder')
    expect(beforeWrite).toBeDefined()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The altered row exercises the ownership check using its ID and bot ID.
    stored.set('reminder', { id: 'reminder', bot: { botId: another.id } } as Automation)
    await expect(controller.delete('reminder', undefined, beforeWrite)).rejects.toThrow(
      'outside the calling bot'
    )
    expect(stored.get('reminder')?.bot?.botId).toBe(another.id)

    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The restored row exercises token revocation with the original owner.
    stored.set('reminder', { id: 'reminder', bot: { botId: bot.id } } as Automation)
    await botToolRelay.revoke(bot.id)
    await expect(controller.delete('reminder', undefined, beforeWrite)).rejects.toThrow(
      'token has ended'
    )
    expect(stored.get('reminder')?.bot?.botId).toBe(bot.id)
  } finally {
    await botToolRelay.revoke(bot.id)
  }
})

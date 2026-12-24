import { afterEach } from 'vitest'
import type { AgentQuickResult, AgentQuickStatus } from '../../shared/agents/agents-contract'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'
export const opened: Harness[] = []
afterEach(() => {
  for (const h of opened.splice(0).toReversed()) {
    h.dispose()
  }
})

export async function setup() {
  const h = makeHarness()
  opened.push(h)
  const s = h.service
  h.user('ava', 'Ava')
  const a = s.actorOfDevice('dev-ava')!
  const other = h.user('bo', 'Bo')
  const template = await s.createTemplate(a, {
    name: 'Editor',
    content: CONTENT,
    requestKey: 'tpl'
  })
  const { id: instanceId } = await s.createInstance(a, {
    templateId: template.id,
    requestKey: 'bot'
  })
  const home = (await s.openChat(a, { instanceId })).chatId
  const floor = { instanceId, floorId: 'billing' }
  const link = async (floorId: string, name: string) => {
    h.floors.set(floorId, { id: floorId, name })
    const linked = await s.assignFloor(a, { instanceId, floorId, requestKey: floorId })
    return linked.chat!.chatId
  }
  const billing = await link('billing', 'Billing')
  const payroll = await link('payroll', 'Payroll')
  const asks = new Map<string, { text: string; chatId: string }>()
  const reply = async ({
    chatId,
    messageId,
    sentText
  }: {
    chatId: string
    messageId: string
    sentText: string
  }): Promise<AgentQuickStatus> => {
    const actual = asks.get(messageId)
    if (!actual || actual.chatId !== chatId || actual.text !== sentText) {
      return { status: 'pending' }
    }
    return {
      status: 'complete',
      reply: { role: 'assistant', text: `Answer to ${actual.text}`, id: messageId, createdAt: 10 }
    }
  }
  const original = h.ports.chats.send
  h.ports.chats.send = async (input) => {
    if (!input.beforeDelivery()) {
      throw new Error('Not admitted')
    }
    asks.set(input.messageId, { chatId: input.chatId, text: input.text })
    await original(input)
    input.admitted?.()
  }
  h.ports.chats.quickReply = reply
  const ask = (text: string, requestKey: string) => s.quickAsk(a, { instanceId, text, requestKey })
  return { h, s, a, other, instanceId, home, floor, billing, payroll, ask, asks, reply, link }
}

export function assigned(result: AgentQuickResult) {
  if (result.status !== 'assigned') {
    throw new Error('Expected assignment')
  }
  return result
}

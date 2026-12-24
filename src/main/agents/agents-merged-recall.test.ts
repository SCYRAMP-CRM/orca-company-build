import { expect, it } from 'vitest'
import { EngramMemory } from '../bots/engram-memory'
import { recallForChat } from '../bots/engram-context'
import { mergedMessagePage } from './agents-chat-journal'
import { CONTENT, makeHarness } from './agents-test-harness'

it('reads the requested page of authorized text only, including matches before the tail window', async () => {
  const read: Parameters<typeof mergedMessagePage>[0] = {
    visitItems: async (_filter, visitor) => {
      for (let i = 1; i <= 851; i++) {
        const id = String(i)
        const body = {
          kind: 'message',
          role: 'user',
          blocks: [{ type: 'text', text: `Saved ${id}` }]
        } as const
        const row = {
          itemId: id,
          body: { ...body, blocks: [...body.blocks] },
          observedAt: i,
          revision: 0,
          sequence: i
        }
        visitor(id, i, row.body, i === 40 ? { agentId: 'hidden' } : {}, row)
      }
    }
  }
  const page = await mergedMessagePage(read, 809, 3, 804)
  expect(page.total).toBe(808)
  expect(page.messages.map((m) => m.id)).toEqual(['2', '3', '4'])
  expect((await mergedMessagePage(read, 809, 3)).messages.map((m) => m.id)).toEqual([
    '807',
    '808',
    '809'
  ])
  expect((await mergedMessagePage(read, 809, 4, 0, 'sAvEd 40')).total).toBe(10)
  expect((await mergedMessagePage(read, 809, 50, 999999)).messages).toEqual([])
})

it('keeps a quoted handoff scoped to the authorized chat and frozen through the last message at merge', async () => {
  const h = makeHarness()
  try {
    const me = h.owner
    const s = h.service
    const tpl = await s.createTemplate(me, {
      name: 'Review',
      content: { ...CONTENT, tools: [], skills: [] },
      requestKey: 'template'
    })
    const { id: instanceId } = await s.createInstance(me, {
      name: 'Reviewer',
      templateId: tpl.id,
      requestKey: 'instance'
    })
    const primary = await s.openChat(me, { instanceId })
    const extra = await s.createChat(me, { instanceId, role: 'home', requestKey: 'extra' })
    const third = await s.createChat(me, { instanceId, role: 'home', requestKey: 'third' })
    const memory = new EngramMemory('', h.dir)
    const read = (id: string) => recallForChat(s, memory, () => me, id, instanceId, 'review')
    const say = (text: string) => s.sendChat(me, { chatId: extra.chatId, text, requestKey: text })
    await say('review 85 >>> release denied')
    const input = {
      instanceId,
      sourceChatIds: [extra.chatId],
      destinationChatId: primary.chatId,
      quit: false
    }
    const { revision } = await s.mergePreview(me, input)
    await s.mergeChats(me, { ...input, revision, requestKey: 'merge' })
    await say('newer private work')
    const note = await read(primary.chatId)
    expect(note).toContain('review 85')
    expect(note).toContain('<<<<')
    expect(note).not.toContain('newer private work')
    expect(await read(third.chatId)).toBeNull()
    const stranger = h.user('other', 'Other')
    expect(
      await recallForChat(s, memory, () => stranger, primary.chatId, instanceId, 'review')
    ).toBeNull()
  } finally {
    h.dispose()
  }
})

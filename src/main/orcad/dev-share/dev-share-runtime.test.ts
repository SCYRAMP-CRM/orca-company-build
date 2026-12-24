import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { withTeamSharingOn } from '../../bots/team-share/team-sharing-switch.test-fixture'
import { makeShareFixture } from './dev-share-runtime.test-fixture'

withTeamSharingOn()

it('routes only the accepted teammate’s own text chat through the real bot share dispatcher', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-crm-isolated-'))
  const { service, target, bot, id, other, elsewhere, items, disableTools, remove, dispose } =
    makeShareFixture(root)
  try {
    expect(service.catalog()).toEqual([{ ...target, name: bot.name }])
    expect(await service.run(target, { kind: 'list' }, () => true)).toEqual({
      chats: [{ id, title: 'Test chat' }]
    })
    const send = {
      kind: 'send' as const,
      chatId: id,
      messageId: 'synthetic-operation',
      text: 'hello'
    }
    for (const chatId of [other, elsewhere]) {
      await expect(service.run(target, { ...send, chatId }, () => true)).rejects.toThrow()
      await expect(service.run(target, { kind: 'open', chatId }, () => true)).rejects.toThrow()
    }
    await expect(service.run({ ...target, shareId: 'another' }, send, () => true)).rejects.toThrow()
    await expect(service.run(target, send, () => false)).rejects.toThrow()
    disableTools(false)
    await expect(service.run(target, send, () => true)).rejects.toThrow()
    expect(items).toEqual([])
    disableTools(true)
    expect(await service.run(target, send, () => true)).toEqual({ accepted: true })
    expect(await service.run(target, { kind: 'open', chatId: id }, () => true)).toEqual({
      messages: [
        { id: 'u1', role: 'user', text: 'hello' },
        { id: 'a1', role: 'assistant', text: 'Received hello' }
      ],
      busy: false
    })
    remove()
    await expect(service.run(target, send, () => true)).rejects.toThrow()
    expect(service.present(target)).toBe(false)
  } finally {
    dispose()
    if (resolve(root).startsWith(resolve(tmpdir(), 'orca-crm-isolated-'))) {
      rmSync(root, { recursive: true, force: true })
    }
  }
})

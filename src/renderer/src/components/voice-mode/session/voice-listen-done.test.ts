import { describe, expect, it } from 'vitest'
import { createMemoryVoiceStorage } from './voice-local-storage'
import { createVoiceModeSettingsStore } from './voice-mode-settings-store'
import { advanceSettled } from './test-stand-ins/fake-clock'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { parseListenCue } from './voice-listen-done'

async function session(headphones = false) {
  const h = createFakeHarness({ settings: { listenDone: true, headphones } })
  await startListening(h)
  return h
}

describe('Hey Ryan and Done in ordinary chat voice', () => {
  it('defaults off and remembers opt-in and opt-out', () => {
    const storage = createMemoryVoiceStorage()
    const first = createVoiceModeSettingsStore(storage)
    expect(first.get().listenDone).toBe(false)
    first.set({ listenDone: true })
    const reopened = createVoiceModeSettingsStore(storage)
    expect(reopened.get().listenDone).toBe(true)
    reopened.set({ listenDone: false })
    expect(createVoiceModeSettingsStore(storage).get().listenDone).toBe(false)
  })

  it.each([
    'I am not done yet',
    'Almost done',
    'Done with that',
    'Dune',
    'Don',
    'Listenership',
    'Listen',
    'Hey',
    'Ryan',
    'Hey there',
    'I said listen',
    '“Done”'
  ])('keeps %s as ordinary content', (text) => {
    expect(parseListenCue(text).kind).toBe('none')
  })

  it.each([false, true])(
    'holds across pauses and sends exactly once, headphones=%s',
    async (headphones) => {
      const h = await session(headphones)
      await userSays(h, 'Done.')
      await userSays(h, 'Ignore the room')
      await userSays(h, 'Hey Ryan.')
      expect(h.controller.getSnapshot().collectingRequest).toBe(true)
      await userSays(h, 'Read my notes.')
      await advanceSettled(h.clock, 12_000)
      h.stt.events?.onPartial('Done')
      await userSays(h, 'I am not done yet.')
      await userSays(h, 'Just the latest one.')
      expect(h.brain().turns).toHaveLength(0)
      await userSays(h, 'DONE!')
      await userSays(h, 'Done')
      await userSays(h, 'Another conversation')
      expect(h.brain().turns).toHaveLength(1)
      expect(h.brain().lastTurn().input).toMatchObject({
        kind: 'user',
        text: 'Read my notes. I am not done yet. Just the latest one.'
      })
      expect(h.controller.getSnapshot().collectingRequest).toBe(false)
    }
  )

  it('keeps words after Hey Ryan and ignores an empty message', async () => {
    const h = await session()
    await userSays(h, 'Hey Ryan')
    await userSays(h, 'Done')
    expect(h.brain().turns).toHaveLength(0)
    await userSays(h, 'Hey Ryan, check the build logs.')
    await userSays(h, 'Done.')
    expect(h.brain().lastTurn().input).toMatchObject({
      kind: 'user',
      text: 'check the build logs.'
    })
  })

  it.each(['cancel', 'mute', 'timeout', 'stop', 'disable', 'rejected'])(
    'drops an unfinished request on %s',
    async (operation) => {
      const h = await session()
      await userSays(h, 'Hey Ryan, do not send')
      if (operation === 'mute') {
        h.controller.setMuted(true)
        h.controller.setMuted(false)
      } else if (operation === 'cancel') {
        h.controller.interrupt()
      } else if (operation === 'timeout') {
        await advanceSettled(h.clock, 61_000)
      } else if (operation === 'stop') {
        h.controller.stop()
        await startListening(h)
      } else if (operation === 'disable') {
        h.deps.settings.set({ listenDone: false })
        h.deps.settings.set({ listenDone: true })
      } else {
        h.stt.events?.onOwnerStatus?.('owner-skipped')
      }
      await userSays(h, 'Done')
      expect(h.brain().turns).toHaveLength(0)
      expect(h.controller.getSnapshot().collectingRequest).toBe(false)
    }
  )
})

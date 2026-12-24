import { describe, expect, it } from 'vitest'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { createFakeSttEngine, type FakeSttEngine } from './test-stand-ins/fake-speech'

/** A second recogniser ("local-host") beside the harness's browser one, logging stop and start order. */
function withLocalEngine(h: ReturnType<typeof createFakeHarness>): {
  local: FakeSttEngine
  order: string[]
} {
  const order: string[] = []
  const local = createFakeSttEngine({ id: 'local-host' })
  const browserOnly = h.deps.speech.getSttEngine
  h.deps.speech.getSttEngine = (id) => (id === 'local-host' ? local : browserOnly(id))
  for (const [name, engine] of [
    ['browser', h.stt],
    ['local', local]
  ] as const) {
    const start = engine.start
    engine.start = async (options) => {
      order.push(`${name} start`)
      const session = await start(options)
      const stop = session.stop
      session.stop = () => {
        order.push(`${name} stop`)
        stop()
      }
      return session
    }
  }
  return { local, order }
}

describe('switching the Listening engine during a session', () => {
  it('stops the old recogniser before starting the new one, both ways, in the same session', async () => {
    const h = createFakeHarness()
    const { local, order } = withLocalEngine(h)
    await startListening(h)
    expect(order).toEqual(['browser start'])

    // While idle the swap waits for the next backstop tick (at most 1 s).
    h.deps.settings.set({ sttEngine: 'local-host' })
    await advanceSettled(h.clock, 1_100)
    expect(order).toEqual(['browser start', 'browser stop', 'local start'])
    expect(local.session?.stopped).toBe(false)

    h.deps.settings.set({ sttEngine: 'web-speech' })
    await advanceSettled(h.clock, 1_100)
    expect(order).toEqual([
      'browser start',
      'browser stop',
      'local start',
      'local stop',
      'browser start'
    ])
    expect(h.controller.getSnapshot().phase).not.toBe('off')
  })

  it('waits for a quiet moment: nothing is swapped while a turn is under way', async () => {
    const h = createFakeHarness()
    const { order } = withLocalEngine(h)
    await startListening(h)
    await userSays(h, 'tell me the status')
    expect(h.controller.getSnapshot().phase).not.toBe('listening')

    h.deps.settings.set({ sttEngine: 'local-host' })
    await advanceSettled(h.clock, 500)
    expect(order).toEqual(['browser start'])

    const turn = h.brain().lastTurn()
    turn.text('All good here. ')
    turn.done()
    await flushMicrotasks()
    h.speaker().playAll()
    await advanceSettled(h.clock, 1_000)
    expect(order).toEqual(['browser start', 'browser stop', 'local start'])
  })
})

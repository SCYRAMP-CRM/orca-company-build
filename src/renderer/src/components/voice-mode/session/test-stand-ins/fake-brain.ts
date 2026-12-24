// A brain the test scripts turn by turn: words, actions (through the real `act`), done or failure.
import type {
  VoiceAction,
  VoiceActionResult,
  VoiceAvailability,
  VoiceBrain,
  VoiceBrainEvent,
  VoiceBrainInput,
  VoiceBrainTurnDeps,
  VoiceLayerId
} from '../../contracts'
import type { VoiceFailure } from '../../voice-failure'
import { layerMethod } from '../voice-layer-checks'

export type FakeBrainTurn = {
  input: VoiceBrainInput
  deps: VoiceBrainTurnDeps
  text(delta: string): void
  action(action: VoiceAction): Promise<VoiceActionResult>
  done(): void
  fail(error: VoiceFailure): void
  ended: boolean
}

export type FakeBrain = VoiceBrain & {
  layer: VoiceLayerId
  turns: FakeBrainTurn[]
  spoken: string[]
  openCalls: number
  closeCalls: number
  availabilityResult: VoiceAvailability
  /** Settles a pending `open()`. Opens resolve at once unless `holdOpen` was set. */
  holdOpen: boolean
  resolveOpen(): void
  rejectOpen(error: VoiceFailure): void
  lastTurn(): FakeBrainTurn
}

type Item = { event: VoiceBrainEvent } | { end: true } | { error: VoiceFailure }

function createTurn(
  input: VoiceBrainInput,
  deps: VoiceBrainTurnDeps
): {
  turn: FakeBrainTurn
  iterable: AsyncIterable<VoiceBrainEvent>
} {
  const items: Item[] = []
  let wake: (() => void) | null = null
  const push = (item: Item): void => {
    items.push(item)
    wake?.()
    wake = null
  }
  const turn: FakeBrainTurn = {
    input,
    deps,
    ended: false,
    text: (delta) => push({ event: { type: 'text', delta } }),
    async action(action) {
      const result = await deps.act(action)
      push({ event: { type: 'action', action, result } })
      return result
    },
    done: () => {
      push({ event: { type: 'done', firstTextMs: null } })
      push({ end: true })
    },
    fail: (error) => push({ error })
  }
  deps.signal.addEventListener('abort', () => push({ end: true }), { once: true })
  async function* run(): AsyncGenerator<VoiceBrainEvent> {
    try {
      for (;;) {
        const item = items.shift()
        if (!item) {
          await new Promise<void>((resolve) => {
            wake = resolve
          })
          continue
        }
        if ('end' in item) {
          return
        }
        if ('error' in item) {
          throw item.error
        }
        yield item.event
      }
    } finally {
      turn.ended = true
    }
  }
  return { turn, iterable: run() }
}

export function createFakeBrain(layer: VoiceLayerId = 'api-anthropic'): FakeBrain {
  let settleOpen: { resolve: () => void; reject: (error: VoiceFailure) => void } | null = null
  const brain: FakeBrain = {
    id: layer,
    method: layerMethod(layer),
    layer,
    turns: [],
    spoken: [],
    openCalls: 0,
    closeCalls: 0,
    availabilityResult: { ok: true },
    holdOpen: false,
    availability: () => Promise.resolve(brain.availabilityResult),
    open() {
      brain.openCalls += 1
      if (!brain.holdOpen) {
        return Promise.resolve()
      }
      return new Promise<void>((resolve, reject) => {
        settleOpen = { resolve, reject }
      })
    },
    resolveOpen: () => settleOpen?.resolve(),
    rejectOpen: (error) => settleOpen?.reject(error),
    turn(input, deps) {
      const { turn, iterable } = createTurn(input, deps)
      brain.turns.push(turn)
      return iterable
    },
    noteSpoken: (heard) => {
      brain.spoken.push(heard)
    },
    close() {
      brain.closeCalls += 1
      return Promise.resolve()
    },
    lastTurn() {
      const last = brain.turns.at(-1)
      if (!last) {
        throw new Error('no brain turn yet')
      }
      return last
    }
  }
  return brain
}

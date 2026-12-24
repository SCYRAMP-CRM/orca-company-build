// A manual clock for tests: time moves only when the test says so; due timers run in order.
import type { VoiceClock } from '../voice-core-deps'

export type FakeClock = VoiceClock & {
  /** Moves time forward, running each due timer at its own time (synchronously). */
  advance(ms: number): void
  set(atMs: number): void
  pendingTimers(): number
}

export function createFakeClock(startMs = 10_000): FakeClock {
  let current = startMs
  let seq = 0
  let timers: { at: number; id: number; run: () => void }[] = []
  return {
    now: () => current,
    after(ms, run) {
      seq += 1
      const timer = { at: current + Math.max(0, ms), id: seq, run }
      timers.push(timer)
      return () => {
        timers = timers.filter((entry) => entry !== timer)
      }
    },
    advance(ms) {
      const end = current + ms
      for (;;) {
        const due = timers
          .filter((timer) => timer.at <= end)
          .sort((a, b) => a.at - b.at || a.id - b.id)[0]
        if (!due) {
          break
        }
        timers = timers.filter((timer) => timer !== due)
        current = Math.max(current, due.at)
        due.run()
      }
      current = end
    },
    set(atMs) {
      current = atMs
    },
    pendingTimers: () => timers.length
  }
}

/** Lets queued promise callbacks run (no real time passes). */
export async function flushMicrotasks(rounds = 30): Promise<void> {
  for (let index = 0; index < rounds; index++) {
    await Promise.resolve()
  }
}

/** Advance in steps, letting promises settle between them. */
export async function advanceSettled(clock: FakeClock, ms: number, stepMs = 100): Promise<void> {
  let left = ms
  while (left > 0) {
    const step = Math.min(stepMs, left)
    clock.advance(step)
    left -= step
    await flushMicrotasks()
  }
}

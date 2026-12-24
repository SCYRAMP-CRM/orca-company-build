// A session keeps running in a hidden tab, where sub-second timers are throttled. Every speech
// decision therefore compares performance.now() values when something arrives. The microphone
// monitor publishes its 20 Hz level messages (from the audio thread) here as the clock tick; a
// timer only adds a punctual wake-up while the page is visible.

type TickListener = (nowMs: number) => void

const tickListeners = new Set<TickListener>()

export function speechNow(): number {
  return performance.now()
}

export function publishSpeechTick(nowMs: number): void {
  for (const listener of tickListeners) {
    listener(nowMs)
  }
}

export function subscribeSpeechTick(listener: TickListener): () => void {
  tickListeners.add(listener)
  return () => {
    tickListeners.delete(listener)
  }
}

export type SpeechWakeup = {
  /** Calls back once, on the first tick or timer at or after `dueMs`. Replaces an earlier `at`. */
  at(dueMs: number): void
  clear(): void
}

export function createSpeechWakeup(onDue: (nowMs: number) => void): SpeechWakeup {
  let dueMs: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let unsubscribe: (() => void) | null = null

  const clear = (): void => {
    dueMs = null
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    unsubscribe?.()
    unsubscribe = null
  }

  const check = (nowMs: number): void => {
    if (dueMs === null || nowMs < dueMs) {
      return
    }
    clear()
    onDue(nowMs)
  }

  const armTimer = (): void => {
    if (dueMs === null) {
      return
    }
    timer = setTimeout(
      () => {
        timer = null
        const nowMs = speechNow()
        if (dueMs !== null && nowMs < dueMs) {
          armTimer()
          return
        }
        check(nowMs)
      },
      Math.max(0, Math.ceil(dueMs - speechNow()))
    )
  }

  return {
    at(nextDueMs) {
      if (nextDueMs === dueMs) {
        return
      }
      clear()
      dueMs = nextDueMs
      unsubscribe = subscribeSpeechTick(check)
      armTimer()
    },
    clear
  }
}

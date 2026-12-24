import type { VoiceCoreDeps } from './voice-core-deps'

const DICTATION_HANDOVER_MS = 3_000

/** Stop or cancel dictation, then wait for idle before the voice session opens capture. */
export function handOverDictation(
  deps: Pick<VoiceCoreDeps, 'dictation' | 'clock'>
): Promise<boolean> {
  const { dictation, clock } = deps
  const state = dictation.state()
  if (state === 'idle') {
    return Promise.resolve(true)
  }
  if (state === 'listening') {
    dictation.control('stop')
  } else if (state === 'starting' || state === 'error') {
    dictation.control('cancel')
  }
  return new Promise((resolve) => {
    let done = false
    let unsubscribe: (() => void) | null = null
    let cancelTimer: (() => void) | null = null
    const finish = (ok: boolean): void => {
      if (!done) {
        done = true
        unsubscribe?.()
        cancelTimer?.()
        resolve(ok)
      }
    }
    unsubscribe = dictation.subscribe(() => {
      if (dictation.state() === 'idle') {
        finish(true)
      }
    })
    cancelTimer = clock.after(DICTATION_HANDOVER_MS, () => finish(dictation.state() === 'idle'))
    if (dictation.state() === 'idle') {
      finish(true)
    }
  })
}

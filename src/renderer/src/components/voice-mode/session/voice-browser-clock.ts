import type { VoiceClock } from './voice-core-deps'

/** `performance.now()` times; one-shot timers only (no recurring timer in renderer code). */
export const browserVoiceClock: VoiceClock = {
  now: () => performance.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  }
}

/** Web Lock `ifAvailable`: the release, or null when another tab holds it. Without the API the
 *  page still runs one session; other tabs cannot be told. */
export async function takeBrowserWebLock(name: string): Promise<(() => void) | null> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) {
    return () => {}
  }
  return new Promise<(() => void) | null>((resolve) => {
    void locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null)
          return undefined
        }
        return new Promise<void>((release) => resolve(() => release()))
      })
      .catch(() => resolve(null))
  })
}

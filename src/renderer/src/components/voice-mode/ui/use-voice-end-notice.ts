import { useEffect, useRef, useState } from 'react'
import type { VoiceEndReason, VoiceError, VoiceModeController } from '../contracts'

const END_SHOWN_MS = 3000
const ERROR_SHOWN_MS = 6000

export type VoiceEndNotice = { reason: VoiceEndReason; error: VoiceError | null }

/**
 * Why the last session ended, for a moment after it did. A fatal error keeps showing after the
 * `stop()` that leaves phase `error`, read from the `error` and `lastEndReason` that stop keeps.
 */
export function useVoiceEndNotice(controller: VoiceModeController): {
  notice: VoiceEndNotice | null
  dismiss: () => void
} {
  const [notice, setNotice] = useState<VoiceEndNotice | null>(null)
  // The phase seen at render, so an end that lands before the subscription is not missed.
  const seenPhase = useRef(controller.getSnapshot().phase)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = (): void => {
      const snapshot = controller.getSnapshot()
      if (snapshot.phase === seenPhase.current) {
        return
      }
      const wasOn = seenPhase.current !== 'off'
      seenPhase.current = snapshot.phase
      clearTimeout(timer)
      if (snapshot.phase !== 'off') {
        setNotice(null)
        return
      }
      if (!wasOn || snapshot.lastEndReason === null) {
        return
      }
      const ended = { reason: snapshot.lastEndReason, error: snapshot.error }
      setNotice(ended)
      timer = setTimeout(
        () => setNotice(null),
        ended.reason === 'error' ? ERROR_SHOWN_MS : END_SHOWN_MS
      )
    }
    const unsubscribe = controller.subscribe(check)
    check()
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [controller])
  return { notice, dismiss: () => setNotice(null) }
}

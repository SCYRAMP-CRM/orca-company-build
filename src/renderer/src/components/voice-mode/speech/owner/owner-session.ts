import type { SttEvents, SttSession } from '../../contracts-speech'
import { toVoiceError, VoiceFailure } from '../../voice-failure'
import { OwnerClient } from './owner-client'
import { OwnerUtterance, type OwnerClip } from './owner-utterance'
import { decodeOwnerProfile, ownerProfileValue, subscribeOwnerProfile } from './owner-profile'

type Capture = (
  signal: AbortSignal,
  frame: (pcm: Float32Array) => void,
  lost: () => void
) => Promise<void>
type Verifier = Pick<OwnerClient, 'ready' | 'recognize' | 'close'>

export function startOwnerSession(
  events: SttEvents,
  capture: Capture,
  createClient: () => Verifier = () => new OwnerClient()
): SttSession {
  const raw = ownerProfileValue()
  const profile = decodeOwnerProfile(raw)
  if (!profile) {
    throw new VoiceFailure('owner-profile-required')
  }

  let stopped = false
  let paused = false
  let gated = false
  let client: Verifier | null = null
  let active: AbortController | null = null
  let processing = false
  const invalidate = (): void => {
    active?.abort()
    active = null
    if (processing || stopped || paused) {
      client?.close()
      client = null
    }
    processing = false
    events.onOwnerStatus?.(null)
  }
  const stop = (): void => {
    if (stopped) {
      return
    }
    stopped = true
    unsubscribe()
    invalidate()
  }
  const fail = (error: unknown): void => {
    if (stopped) {
      return
    }
    stop()
    const reason = toVoiceError(error)
    events.onError(reason.code === 'unknown' ? { code: 'owner-unavailable' } : reason)
  }
  const profileCurrent = (): boolean => {
    if (ownerProfileValue() === raw) {
      return true
    }
    fail(new VoiceFailure('owner-profile-required'))
    return false
  }
  const unsubscribe = subscribeOwnerProfile(profileCurrent)

  const listen = async (signal: AbortSignal): Promise<void> => {
    if (!client) {
      processing = true
      events.onOwnerStatus?.('owner-loading')
      client = createClient()
      await client.ready()
      if (signal.aborted) {
        return
      }
      processing = false
    }
    if (!profileCurrent()) {
      return
    }
    const verifier = client
    const utterance = new OwnerUtterance()
    const check = async ({ pcm, startedAtMs, speechEndedAtMs }: OwnerClip): Promise<void> => {
      processing = true
      events.onOwnerStatus?.('owner-checking')
      const text = await verifier.recognize(pcm, profile)
      if (signal.aborted || !profileCurrent()) {
        return
      }
      processing = false
      events.onOwnerStatus?.(text ? null : 'owner-skipped')
      if (text && !signal.aborted) {
        events.onSpeechStart()
        if (!signal.aborted) {
          events.onUtterance(text, { startedAtMs, speechEndedAtMs })
        }
      }
    }
    events.onOwnerStatus?.('allow-microphone')
    await capture(
      signal,
      (samples) => {
        if (signal.aborted) {
          return
        }
        try {
          const clip = utterance.push(samples, performance.now(), processing)
          if (clip === 'skipped') {
            events.onOwnerStatus?.('owner-skipped')
          } else if (clip && profileCurrent()) {
            void check(clip).catch((error) => {
              if (!signal.aborted) {
                fail(error)
              }
            })
          }
        } catch (error) {
          fail(error)
        }
      },
      () => {
        if (!signal.aborted) {
          fail(new VoiceFailure('mic-missing'))
        }
      }
    )
    if (!signal.aborted) {
      events.onOwnerStatus?.(null)
      events.onListening()
    }
  }

  const update = (): void => {
    if (stopped) {
      return
    }
    if (paused || gated) {
      invalidate()
    } else if (!active) {
      active = new AbortController()
      const { signal } = active
      void listen(signal).catch((error) => {
        if (!signal.aborted) {
          fail(error)
        }
      })
    }
  }
  update()
  return {
    pause() {
      paused = true
      update()
    },
    resume() {
      paused = false
      update()
    },
    gate(value) {
      gated = value
      update()
    },
    mayAllowAt: () => false,
    stop
  }
}

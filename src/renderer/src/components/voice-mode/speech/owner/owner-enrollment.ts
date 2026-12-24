import { useAppStore } from '@/store'
import { VOICE_MODE_WEB_LOCK } from '../../contracts'
import { takeBrowserWebLock } from '../../session/voice-browser-clock'
import { VoiceFailure } from '../../voice-failure'
import { openMicCapture } from '../mic-monitor/mic-capture'
import { OwnerClient } from './owner-client'
import { ENROLL_SAMPLES, SAMPLE_RATE } from './owner-policy'
import { saveOwnerProfile, subscribeOwnerProfile } from './owner-profile'

export type EnrollmentStage = 'loading' | 'permission' | 'preparing' | 'checking' | number

async function record(
  signal: AbortSignal,
  report: (stage: EnrollmentStage) => void
): Promise<Float32Array> {
  const samples = new Float32Array(ENROLL_SAMPLES)
  // Let the device settle before asking the speaker to start.
  let offset = -SAMPLE_RATE
  const mic = new AbortController()
  const result = Promise.withResolvers<Float32Array>()
  const failed = (): void => result.reject(new VoiceFailure('mic-missing'))
  signal.addEventListener('abort', failed)
  const timeout = setTimeout(failed, 60000)
  try {
    report('permission')
    void openMicCapture({
      onLevel: () => {},
      onEnded: failed,
      owner: {
        signal: mic.signal,
        onFrame(frame) {
          if (offset < 0) {
            offset += frame.length
            if (offset === 0) {
              report(samples.length / SAMPLE_RATE)
            }
            return
          }
          samples.set(frame, offset)
          offset += frame.length
          if (offset === samples.length) {
            result.resolve(samples)
          } else if (offset % SAMPLE_RATE === 0) {
            report((samples.length - offset) / SAMPLE_RATE)
          }
        }
      }
    }).then(() => {
      if (!mic.signal.aborted) {
        report('preparing')
      }
    }, result.reject)
    return await result.promise
  } catch (error) {
    samples.fill(0)
    throw error
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', failed)
    mic.abort()
  }
}

export async function enrollOwner(
  signal: AbortSignal,
  report: (stage: EnrollmentStage) => void
): Promise<void> {
  const release = await takeBrowserWebLock(VOICE_MODE_WEB_LOCK)
  if (!release) {
    throw new VoiceFailure('active-elsewhere')
  }
  const cancel = new AbortController()
  const stop = (): void => cancel.abort()
  const onDictation = (): void => {
    if (useAppStore.getState().dictationState !== 'idle') {
      stop()
    }
  }
  const unsubscribe = useAppStore.subscribe(onDictation)
  const unwatch = subscribeOwnerProfile(stop)
  signal.addEventListener('abort', stop)
  window.addEventListener('pagehide', stop)
  let client: OwnerClient | undefined
  try {
    onDictation()
    if (signal.aborted || cancel.signal.aborted) {
      throw new VoiceFailure('mic-busy')
    }
    client = new OwnerClient()
    cancel.signal.addEventListener('abort', () => client?.close())
    await client.ready()
    cancel.signal.throwIfAborted()
    const pcm = await record(cancel.signal, report)
    cancel.signal.throwIfAborted()
    report('checking')
    const embedding = await client.enroll(pcm)
    cancel.signal.throwIfAborted()
    saveOwnerProfile(embedding)
  } finally {
    unsubscribe()
    unwatch()
    signal.removeEventListener('abort', stop)
    window.removeEventListener('pagehide', stop)
    client?.close()
    release()
  }
}

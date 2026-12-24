// The monitor and the private owner engine share device selection and the capture worklet.
import captureWorkletUrl from '@/components/dictation/dictation-capture-worklet?worker&url'
import {
  DICTATION_CAPTURE_WORKLET_NAME,
  type DictationCaptureWorkletMessage,
  type DictationCaptureWorkletOptions
} from '@/components/dictation/dictation-capture-worklet-protocol'
import { openMicrophoneCaptureStream } from '@/components/dictation/microphone-devices'
import { useAppStore } from '@/store'
import { DICTATION_METER_WINDOW_MS } from '../../../../../../shared/speech/dictation/dictation-audio-meter'
import { VoiceFailure } from '../../voice-failure'
import { microphoneFailure } from './mic-errors'

// The ordinary monitor only uses levels. Owner verification also needs 50 ms PCM frames.
const WORKLET_OPTIONS: DictationCaptureWorkletOptions = {
  outputSampleRate: 16_000,
  frameSamples: 16_000,
  levelWindowMs: DICTATION_METER_WINDOW_MS
}

export type MicCapture = {
  track: MediaStreamTrack
  close(): void
}

export async function openMicCapture(handlers: {
  onLevel(level: { rms: number; peak: number }, atMs: number): void
  onEnded(): void
  owner?: { signal: AbortSignal; onFrame(samples: Float32Array): void }
}): Promise<MicCapture> {
  if (!window.isSecureContext) {
    throw new VoiceFailure('insecure-context')
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new VoiceFailure('mic-missing', 'no getUserMedia')
  }
  const voice = useAppStore.getState().settings?.voice
  let stream: MediaStream
  try {
    ;({ stream } = await openMicrophoneCaptureStream({
      preferredDeviceId: voice?.microphoneDeviceId ?? null,
      preferredDeviceLabel: voice?.microphoneDeviceLabel ?? null,
      getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
      enumerateDevices: () => navigator.mediaDevices.enumerateDevices()
    }))
  } catch (error) {
    throw microphoneFailure(error, window.isSecureContext)
  }
  const track = stream.getAudioTracks()[0]
  if (!track) {
    stream.getTracks().forEach((each) => each.stop())
    throw new VoiceFailure('mic-missing', 'no audio track')
  }
  const { owner } = handlers
  if (owner && (owner.signal.aborted || track.getSettings().noiseSuppression !== true)) {
    stream.getTracks().forEach((each) => each.stop())
    throw new VoiceFailure('owner-unavailable')
  }
  let context: AudioContext
  try {
    context = new AudioContext()
  } catch {
    stream.getTracks().forEach((each) => each.stop())
    throw new VoiceFailure('mic-missing')
  }
  let closed = false
  const close = (): void => {
    if (closed) {
      return
    }
    closed = true
    owner?.signal.removeEventListener('abort', close)
    track.removeEventListener('ended', ended)
    track.removeEventListener('mute', ended)
    stream.getTracks().forEach((each) => each.stop())
    if (context.state !== 'closed') {
      void context.close().catch(() => undefined)
    }
  }
  const ended = (): void => {
    if (!closed) {
      handlers.onEnded()
    }
  }
  try {
    owner?.signal.addEventListener('abort', close)
    await Promise.all([
      context.state === 'suspended' ? context.resume() : undefined,
      context.audioWorklet.addModule(captureWorkletUrl)
    ])
    const source = context.createMediaStreamSource(stream)
    const node = new AudioWorkletNode(context, DICTATION_CAPTURE_WORKLET_NAME, {
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: owner ? { ...WORKLET_OPTIONS, frameSamples: 800 } : WORKLET_OPTIONS
    })
    node.port.onmessage = ({ data }: MessageEvent<DictationCaptureWorkletMessage>) => {
      if (!closed && data.type === 'level') {
        handlers.onLevel(data, performance.now())
      } else if (!closed && data.type === 'frame') {
        owner?.onFrame(data.samples)
      }
    }
    if (owner) {
      if (closed || track.readyState !== 'live' || track.muted) {
        throw new VoiceFailure('mic-missing')
      }
      track.addEventListener('mute', ended)
      node.onprocessorerror = ended
    }
    source.connect(node)
    node.connect(context.destination)
    track.addEventListener('ended', ended)
    return { track, close }
  } catch (error) {
    close()
    const name = error instanceof Error ? error.name : 'error'
    throw new VoiceFailure('mic-missing', `audio graph failed: ${name}`)
  }
}

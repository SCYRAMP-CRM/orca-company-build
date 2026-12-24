// Loaded only by the local engine's start(): 16 kHz PCM frames and 50 ms level windows from the
// dictation capture worklet. It listens to the running microphone monitor's echo-cancelled track
// (one capture serves both), and opens its own capture only where the platform runs no monitor.
import captureWorkletUrl from '@/components/dictation/dictation-capture-worklet?worker&url'
import {
  DICTATION_CAPTURE_WORKLET_NAME,
  type DictationCaptureWorkletMessage,
  type DictationCaptureWorkletOptions
} from '@/components/dictation/dictation-capture-worklet-protocol'
import { openMicrophoneCaptureStream } from '@/components/dictation/microphone-devices'
import { useAppStore } from '@/store'
import { DICTATION_SAMPLE_RATE } from '../../../../../../shared/rpc-contract/speech/speech-params'
import { DICTATION_METER_WINDOW_MS } from '../../../../../../shared/speech/dictation/dictation-audio-meter'
import { VoiceFailure } from '../../voice-failure'
import { liveCaptureTrack } from '../capture-hub'
import { microphoneFailure } from '../mic-monitor/mic-errors'

export type LocalCaptureHandlers = {
  onFrame(samples: Float32Array, atMs: number): void
  onLevel(rms: number, atMs: number): void
  onEnded(): void
}

export type LocalCapture = { close(): void }

export type LocalCaptureOpener = (handlers: LocalCaptureHandlers) => Promise<LocalCapture>

// 100 ms frames: small enough that the host hears an utterance's end promptly.
const WORKLET_OPTIONS: DictationCaptureWorkletOptions = {
  outputSampleRate: DICTATION_SAMPLE_RATE,
  frameSamples: DICTATION_SAMPLE_RATE / 10,
  levelWindowMs: DICTATION_METER_WINDOW_MS
}

async function ownStream(): Promise<MediaStream> {
  if (!window.isSecureContext) {
    throw new VoiceFailure('insecure-context')
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new VoiceFailure('mic-missing', 'no getUserMedia')
  }
  const voice = useAppStore.getState().settings?.voice
  try {
    const { stream } = await openMicrophoneCaptureStream({
      preferredDeviceId: voice?.microphoneDeviceId ?? null,
      preferredDeviceLabel: voice?.microphoneDeviceLabel ?? null,
      getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
      enumerateDevices: () => navigator.mediaDevices.enumerateDevices()
    })
    return stream
  } catch (error) {
    throw microphoneFailure(error, window.isSecureContext)
  }
}

export const openLocalCapture: LocalCaptureOpener = async (handlers) => {
  const monitorTrack = await liveCaptureTrack()
  // The monitor owns its track; only a stream opened here is stopped here.
  const owned = monitorTrack ? null : await ownStream()
  const track = monitorTrack ?? owned?.getAudioTracks()[0]
  if (!track) {
    owned?.getTracks().forEach((each) => each.stop())
    throw new VoiceFailure('mic-missing', 'no audio track')
  }
  let context: AudioContext
  try {
    context = new AudioContext()
  } catch {
    owned?.getTracks().forEach((each) => each.stop())
    throw new VoiceFailure('mic-missing', 'no audio context')
  }
  let closed = false
  const ended = (): void => {
    if (!closed) {
      handlers.onEnded()
    }
  }
  const close = (): void => {
    if (closed) {
      return
    }
    closed = true
    track.removeEventListener('ended', ended)
    owned?.getTracks().forEach((each) => each.stop())
    if (context.state !== 'closed') {
      void context.close().catch(() => undefined)
    }
  }
  try {
    await Promise.all([
      context.state === 'suspended' ? context.resume() : undefined,
      context.audioWorklet.addModule(captureWorkletUrl)
    ])
    const source = context.createMediaStreamSource(new MediaStream([track]))
    const node = new AudioWorkletNode(context, DICTATION_CAPTURE_WORKLET_NAME, {
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: WORKLET_OPTIONS
    })
    node.port.onmessage = ({ data }: MessageEvent<DictationCaptureWorkletMessage>) => {
      if (closed) {
        return
      }
      if (data.type === 'frame') {
        handlers.onFrame(data.samples, performance.now())
      } else if (data.type === 'level') {
        handlers.onLevel(data.rms, performance.now())
      }
    }
    source.connect(node)
    node.connect(context.destination)
    if (track.readyState !== 'live') {
      throw new Error('track ended')
    }
    track.addEventListener('ended', ended)
    return { close }
  } catch (error) {
    close()
    const name = error instanceof Error ? error.name : 'error'
    throw new VoiceFailure('mic-missing', `audio graph failed: ${name}`)
  }
}

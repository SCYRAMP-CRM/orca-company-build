// What the running microphone monitor shares with the recogniser inside the speech folder: its
// echo-cancelled track (recognition listens to it where the browser accepts a track, so one
// capture serves both) and its speech runs, which date the start of an utterance.
import { publishSpeechTick } from './speech-clock'

export type CaptureFrame = {
  atMs: number
  speaking: boolean
  /** Start of the current speech run; null while quiet. */
  runStartedAtMs: number | null
  /** Last window judged speech; 0 when never. */
  lastSpeechAtMs: number
  /** Speech in the current run, without the hang-over (the monitor sets it; older publishers
   *  fall back to the run's age). */
  speechMs?: number
}

type FrameListener = (frame: CaptureFrame) => void

const frameListeners = new Set<FrameListener>()
let liveTrack: MediaStreamTrack | null = null
let starting: Promise<void> | null = null
let lastFrame: CaptureFrame | null = null

export function publishCaptureFrame(frame: CaptureFrame): void {
  lastFrame = frame
  for (const listener of frameListeners) {
    listener(frame)
  }
  publishSpeechTick(frame.atMs)
}

export function subscribeCaptureFrames(listener: FrameListener): () => void {
  frameListeners.add(listener)
  return () => {
    frameListeners.delete(listener)
  }
}

/** The monitor is opening the microphone: recognition waits for its track instead of opening
 *  a capture of its own. */
export function publishCaptureStarting(opening: Promise<void>): void {
  starting = opening
  void opening.then(
    () => {
      if (starting === opening) {
        starting = null
      }
    },
    () => {
      if (starting === opening) {
        starting = null
      }
    }
  )
}

export function publishLiveTrack(track: MediaStreamTrack | null): void {
  liveTrack = track
  if (!track) {
    lastFrame = null
  }
}

export async function liveCaptureTrack(): Promise<MediaStreamTrack | null> {
  if (starting) {
    await starting.catch(() => undefined)
  }
  return liveTrack?.readyState === 'live' ? liveTrack : null
}

export function currentCaptureFrame(): CaptureFrame | null {
  return liveTrack ? lastFrame : null
}

// One recognition from start() to its end or abort(). After abort() none of its events reach the
// session, so a result arriving after pause() or gate(true) is dropped.
import {
  resultViews,
  type Recognition,
  type RecognitionErrorEvent,
  type RecognitionResultEvent
} from './recognition-api'

export type RecognitionRunHandlers = {
  onAudioStart(): void
  onResults(views: { text: string; final: boolean }[]): void
  onError(code: string): void
  onEnd(): void
}

export type RecognitionRun = {
  readonly startedAtMs: number
  readonly capturing: boolean
  abort(): void
}

export function startRecognitionRun(options: {
  recognition: Recognition
  lang: string
  processLocally: boolean
  track: MediaStreamTrack | null
  startedAtMs: number
  handlers: RecognitionRunHandlers
}): RecognitionRun {
  const { recognition, handlers } = options
  let live = true
  let capturing = false
  recognition.continuous = true
  recognition.interimResults = true
  recognition.lang = options.lang
  if (options.processLocally) {
    recognition.processLocally = true
  }
  recognition.onaudiostart = () => {
    if (live) {
      capturing = true
      handlers.onAudioStart()
    }
  }
  recognition.onresult = (event: RecognitionResultEvent) => {
    if (live) {
      handlers.onResults(resultViews(event.results))
    }
  }
  recognition.onerror = (event: RecognitionErrorEvent) => {
    if (live) {
      handlers.onError(event.error)
    }
  }
  recognition.onend = () => {
    if (live) {
      live = false
      handlers.onEnd()
    }
  }
  const run: RecognitionRun = {
    startedAtMs: options.startedAtMs,
    get capturing() {
      return capturing
    },
    abort() {
      if (!live) {
        return
      }
      live = false
      recognition.onaudiostart = null
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.abort()
      } catch {
        // Already ended.
      }
    }
  }
  try {
    if (options.track) {
      recognition.start(options.track)
    } else {
      recognition.start()
    }
  } catch {
    live = false
    queueMicrotask(() => handlers.onEnd())
  }
  return run
}

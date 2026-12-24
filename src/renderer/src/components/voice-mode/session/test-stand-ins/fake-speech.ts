// Speech stand-ins driven by the test: it decides when the recogniser hears, when audio plays and
// when the user's voice reaches the monitor.
import type { VoiceAvailability } from '../../contracts'
import type {
  SpeechProcessing,
  SttEngine,
  SttEvents,
  SttSession,
  TtsEngine,
  TtsEvents,
  TtsSpeaker,
  TtsVoice,
  VoiceCue,
  VoiceCuePlayer
} from '../../contracts-speech'
import type { VoiceFailure } from '../../voice-failure'

export type FakeSttSession = SttSession & {
  paused: boolean
  gated: boolean
  stopped: boolean
  gates: boolean[]
}

export type FakeSttEngine = SttEngine & {
  events: SttEvents | null
  session: FakeSttSession | null
  startCalls: number
  availabilityResult: VoiceAvailability
  processingResult: SpeechProcessing
  startError: VoiceFailure | null
}

export function createFakeSttEngine(
  options: { id?: string; echoSafe?: boolean } = {}
): FakeSttEngine {
  const engine: FakeSttEngine = {
    id: options.id ?? 'web-speech',
    echoSafe: options.echoSafe ?? false,
    events: null,
    session: null,
    startCalls: 0,
    availabilityResult: { ok: true },
    processingResult: 'on-device',
    startError: null,
    availability: () => Promise.resolve(engine.availabilityResult),
    processing: () => Promise.resolve(engine.processingResult),
    async start({ events }) {
      engine.startCalls += 1
      if (engine.startError) {
        throw engine.startError
      }
      engine.events = events
      const session: FakeSttSession = {
        paused: false,
        gated: false,
        stopped: false,
        gates: [],
        pause: () => {
          session.paused = true
        },
        resume: () => {
          session.paused = false
        },
        gate: (gated) => {
          session.gated = gated
          session.gates.push(gated)
        },
        stop: () => {
          session.stopped = true
        }
      }
      engine.session = session
      return session
    }
  }
  return engine
}

export type FakeSpeaker = TtsSpeaker & {
  events: TtsEvents
  lang: string
  queue: string[]
  played: string[]
  said: string[]
  playing: boolean
  paused: boolean
  disposed: boolean
  /** Audio starts: `onStart`. */
  start(): void
  /** The next queued piece finished; `onIdle` when nothing is left. */
  playNext(): void
  /** Plays everything queued, then goes idle. */
  playAll(): void
  /** What `cancel()` reports as audibly played of the piece now playing. */
  partial: string
}

export type FakeTtsEngine = TtsEngine & {
  speakers: FakeSpeaker[]
  openCalls: number
  voicesByLang: Record<string, TtsVoice[]>
  availabilityResult: VoiceAvailability
  speaker(): FakeSpeaker
}

function createFakeSpeaker(events: TtsEvents, lang: string): FakeSpeaker {
  let waiters: (() => void)[] = []
  const settle = (): void => {
    const done = waiters
    waiters = []
    done.forEach((resolve) => resolve())
  }
  const speaker: FakeSpeaker = {
    events,
    lang,
    queue: [],
    played: [],
    said: [],
    playing: false,
    paused: false,
    disposed: false,
    partial: '',
    beginReply: () => {
      speaker.played = []
    },
    say: (text) => {
      speaker.queue.push(text)
      speaker.said.push(text)
    },
    drained: () =>
      speaker.queue.length === 0 && !speaker.playing
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiters.push(resolve)),
    pause: () => {
      speaker.paused = true
    },
    resume: () => {
      speaker.paused = false
    },
    cancel: () => {
      const heard = [...speaker.played, speaker.partial].filter(Boolean).join(' ')
      speaker.queue = []
      speaker.partial = ''
      speaker.playing = false
      settle()
      return heard
    },
    dispose: () => {
      speaker.disposed = true
    },
    start: () => {
      if (!speaker.playing && speaker.queue.length > 0) {
        speaker.playing = true
        events.onStart()
      }
    },
    playNext: () => {
      speaker.start()
      const piece = speaker.queue.shift()
      if (piece !== undefined) {
        speaker.played.push(piece)
      }
      if (speaker.queue.length === 0) {
        speaker.playing = false
        events.onIdle()
        settle()
      }
    },
    playAll: () => {
      while (speaker.queue.length > 0) {
        speaker.playNext()
      }
    }
  }
  return speaker
}

export function createFakeTtsEngine(
  options: { gapless?: boolean; pausable?: boolean; echoCancellable?: boolean } = {}
): FakeTtsEngine {
  const engine: FakeTtsEngine = {
    id: 'speech-synthesis',
    echoCancellable: options.echoCancellable ?? false,
    gapless: options.gapless ?? false,
    pausable: options.pausable ?? true,
    speakers: [],
    openCalls: 0,
    voicesByLang: {},
    availabilityResult: { ok: true },
    availability: () => Promise.resolve(engine.availabilityResult),
    voices: (lang) =>
      Promise.resolve(
        engine.voicesByLang[lang] ?? [
          { id: `${lang}-voice`, label: 'Voice', lang, natural: true, processing: 'on-device' }
        ]
      ),
    open: ({ events, lang }) => {
      engine.openCalls += 1
      const speaker = createFakeSpeaker(events, lang)
      engine.speakers.push(speaker)
      return Promise.resolve(speaker)
    },
    speaker: () => {
      const last = engine.speakers.at(-1)
      if (!last) {
        throw new Error('no speaker opened')
      }
      return last
    }
  }
  return engine
}

export type FakeCuePlayer = VoiceCuePlayer & { cues: VoiceCue[]; disposed: boolean }

export function createFakeCuePlayer(): FakeCuePlayer {
  const player: FakeCuePlayer = {
    cues: [],
    disposed: false,
    play: (cue) => {
      player.cues.push(cue)
    },
    dispose: () => {
      player.disposed = true
    }
  }
  return player
}

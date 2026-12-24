// Live voice mode: the speech half of the contract (speech-to-text, text-to-speech, the microphone
// monitor, sound cues). See ./contracts for the rest. All times are `performance.now()` values.
//
// The engine registry (speech/speech-engines) is imported statically by the session core and the
// UI, so an engine object must be cheap: it loads its heavy part (audio worklet, voice model)
// inside `start()` or `open()`.
import type { VoiceAvailability, VoiceError } from './contracts'

/** Where audio or text is processed. `unknown` is treated like `cloud`. */
export type SpeechProcessing = 'on-device' | 'cloud' | 'unknown'

// ---------------------------------------------------------------------------------------------
// Speech to text
// ---------------------------------------------------------------------------------------------

export type SttUtteranceTiming = {
  /** First speech of this utterance. Never earlier than its `onSpeechStart` call. */
  startedAtMs: number
  /** Last heard speech, before the end-of-utterance wait. */
  speechEndedAtMs: number
}

export type SttEvents = {
  onOwnerStatus?(
    status: 'owner-loading' | 'owner-checking' | 'owner-skipped' | 'allow-microphone' | null
  ): void
  /** The recogniser is really capturing: after start, and after every resume or ungate. */
  onListening(): void
  /** Followed by exactly one `onUtterance` or `onSpeechEnd`. */
  onSpeechStart(): void
  /** The words so far in the current utterance (replaces the previous partial). */
  onPartial(text: string): void
  /** The local recogniser may check short speech for an exact cue while this mode is enabled. */
  listenDoneEnabled?(): boolean
  /** The user stopped talking: one complete utterance. */
  onUtterance(text: string, timing: SttUtteranceTiming): void
  /** Speech started but gave no utterance (noise, nothing recognised, or a pause or gate). */
  onSpeechEnd(): void
  onError(error: VoiceError): void
}

export type SttSession = {
  /** Hard stop of capture (mute, dictation hold). Nothing recorded while paused may be delivered
   *  or sent anywhere; a result that arrives after pause() is dropped. */
  pause(): void
  resume(): void
  /** Half-duplex gate while the assistant is audible. Everything heard while gated is dropped.
   *  The engine may stop capture or keep it running and discard, whichever lets it hear again
   *  within 300 ms of `gate(false)`. */
  gate(gated: boolean): void
  /** Whether the recogniser was safely past any capture gap when this utterance began. */
  mayAllowAt?(startedAtMs: number): boolean
  stop(): void
}

export type SttEngine = {
  id: string
  /** Captures privately. Never open a parallel monitor or react to unverified sound. */
  verifiedInputOnly?: boolean
  /** With verifiedInputOnly: every partial and utterance is verified first, so it may stay open
   *  while a reply plays (the owner's verified words interrupt it; echo and other voices cannot). */
  verifiesDuringPlayback?: boolean
  /** True when it hears only the user even while the assistant is audible. */
  echoSafe: boolean
  /** The platform gates live here. The core asks in the pre-flight of every `start()`. */
  availability(): Promise<VoiceAvailability>
  /** Where audio is recognised for this language right now. */
  processing(lang: string): Promise<SpeechProcessing>
  /** Offered only when the browser supports a local pack for this language. */
  localInstaller?(lang: string): Promise<(() => Promise<boolean>) | null>
  /** `lang` is a BCP-47 tag such as `en-IN`. Called after the microphone permission resolved,
   *  which may be outside the click; where there is no microphone monitor this call raises the
   *  permission prompt. Rejects with `VoiceFailure`. */
  start(options: {
    lang: string
    events: SttEvents
    nemotronAfterSpeech?: boolean
    cloudSpeechAccepted?: boolean
  }): Promise<SttSession>
}

// ---------------------------------------------------------------------------------------------
// Text to speech
// ---------------------------------------------------------------------------------------------

export type TtsVoice = {
  id: string
  label: string
  lang: string
  natural: boolean
  /** `cloud`: what the assistant says is sent to the voice's service. */
  processing: SpeechProcessing
}

export type TtsEvents = {
  /** Silent to audible. Fires again after each onIdle. */
  onStart(): void
  /** Audible to nothing queued. May fire in the middle of a reply. */
  onIdle(): void
  onError(error: VoiceError): void
}

export type TtsSpeaker = {
  /** Start of a new reply: forget what was played before. */
  beginReply(): void
  /** Queue one sentence or phrase. Playback starts as soon as it can. */
  say(text: string): void
  /** Resolves when everything queued so far has been played or cancelled. */
  drained(): Promise<void>
  /** Hold playback without dropping the queue; resume() continues. No-ops unless the engine is
   *  `pausable`. */
  pause(): void
  resume(): void
  /** Stop now and drop the queue. Returns what was audibly played of the pieces queued since
   *  beginReply(). */
  cancel(): string
  dispose(): void
}

export type TtsEngine = {
  id: string
  /** Audio leaves through the page's own audio graph, so echo cancellation can remove it. */
  echoCancellable: boolean
  /** Queued pieces play back to back with no audible gap. */
  gapless: boolean
  /** pause() and resume() really hold and continue playback. */
  pausable: boolean
  /** The platform gates live here. The core asks in the pre-flight of every `start()`. */
  availability(): Promise<VoiceAvailability>
  /** Best first. With `voiceId: null` in open() the engine uses its best on-device voice. */
  voices(lang: string): Promise<TtsVoice[]>
  /** Called synchronously inside the click the first time (a later reopen needs no click), so
   *  unlock audio before the first await. Rejects with `VoiceFailure`. */
  open(options: {
    voiceId: string | null
    /** Every engine must verify the actual voice before sending any text off-device. */
    cloudSpeechAccepted?: boolean
    lang: string
    rate: number
    events: TtsEvents
  }): Promise<TtsSpeaker>
}

// ---------------------------------------------------------------------------------------------
// Microphone monitor and sound cues
// ---------------------------------------------------------------------------------------------

/** Echo-cancelled microphone tap: the level meter, and hearing the user talk over the assistant.
 *  `createMicMonitor()` returns null where the platform must not open a second capture beside
 *  the recogniser; the session then runs without a monitor. */
export type MicMonitor = {
  /** Asks for the microphone (the one permission prompt). Rejects with `VoiceFailure`; every
   *  rejection is fatal for the session. */
  start(): Promise<void>
  /** Releases the microphone stream. start() may be called again. */
  stop(): void
  /** Level 0..1, about 20 times a second, also while the page is hidden. */
  subscribeLevel(listener: (level: number) => void): () => void
  /** Fires once each time the user has been speaking for at least `minMs`. */
  subscribeSpeech(listener: () => void, options: { minMs: number }): () => void
  /** The microphone was lost (device unplugged, track ended). */
  subscribeLost(listener: (error: VoiceError) => void): () => void
  /** The user is speaking right now. */
  speaking(): boolean
  /** When speech was last heard; 0 when never. */
  lastSpeechAtMs(): number
  /** The running capture has the browser's echo cancellation applied (speaker barge-in may arm). */
  echoCancelled?(): boolean
}

export type VoiceCue =
  | 'session-start'
  | 'heard'
  | 'working'
  | 'attention'
  | 'not-heard'
  | 'session-end'
  | 'error'

/** Short Web Audio tones (80-180 ms, low gain, no asset files). Create it inside the click. */
export type VoiceCuePlayer = {
  play(cue: VoiceCue): void
  dispose(): void
}

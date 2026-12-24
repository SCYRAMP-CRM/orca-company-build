// Live voice mode: the contract between its parts (session core, the two voice-layer brains,
// speech engines, UI). Each part is written by a different owner against these types, so a change
// here is a change for everyone: agree it first. Speech engine types are in ./contracts-speech.
//
// Phase 1 runs entirely in the browser against RPC methods the host already has.
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { FleetBotRef } from '../../../../shared/bots/bot-fleet-routing'

// ---------------------------------------------------------------------------------------------
// The chat a voice session is attached to
// ---------------------------------------------------------------------------------------------

/** Identity only (compare with `sameVoiceChat`). The chat's title is on the snapshot. */
export type VoiceChatRef = {
  /** Orca session id of a structured chat (tab content type `agent-session`). */
  sessionId: string
  target: RuntimeClientTarget
  /** Agent id on the chat's tab, for example `claude` or `codex`. */
  agent: string
  worktreeId: string
  tabId: string
  /** Canonical bot Chat may stay active without a mounted tab. */
  bot?: FleetBotRef
}

// ---------------------------------------------------------------------------------------------
// Errors. Parts report a code; only the UI turns codes into words.
// A part throws or rejects only with `VoiceFailure` (./voice-failure), never a bare object.
// ---------------------------------------------------------------------------------------------

export type VoiceErrorCode =
  | 'insecure-context'
  | 'mic-denied'
  | 'mic-missing'
  | 'mic-busy'
  | 'stt-unavailable'
  | 'stt-failed'
  | 'owner-profile-required'
  | 'owner-unavailable'
  | 'owner-language'
  | 'owner-enrollment-failed'
  | 'owner-storage'
  /** Local transcription: the Orca computer has no local recogniser installed. */
  | 'local-stt-not-installed'
  /** Local transcription: its Whisper model is not downloaded (or still downloading) there. */
  | 'local-stt-model-missing'
  /** Local transcription: voice input is turned off in the computer's Orca settings. */
  | 'local-stt-voice-off'
  /** Local transcription: the computer could not be asked, or kept failing. */
  | 'local-stt-unreachable'
  /** Local transcription: the computer answered with another model; no audio was sent. */
  | 'local-stt-not-local'
  | 'tts-unavailable'
  | 'tts-failed'
  /** No layer picked yet, or the picked one is not set up (no key, agent not installed). */
  | 'layer-not-configured'
  /** The picked layer's notice (where the chat summary goes) was not accepted yet. */
  | 'layer-notice-required'
  /** The layer's provider differs from the chat's agent and that was not accepted yet. */
  | 'cross-provider-notice-required'
  /** Recognition or the chosen voice runs in a cloud and that was not accepted yet. */
  | 'cloud-speech-notice-required'
  | 'layer-auth'
  | 'layer-rate-limited'
  | 'layer-failed'
  /** Another tab of this browser profile holds the one live voice session. */
  | 'active-elsewhere'
  | 'chat-unavailable'
  /** The chat has not run a turn yet (the Subscription layer needs one). */
  | 'chat-not-started'
  | 'unknown'

/** `detail` is for logs and tooltips. It must never contain a key or token. */
export type VoiceError = { code: VoiceErrorCode; detail?: string }

export type VoiceAvailability = { ok: true } | { ok: false; error: VoiceError }

// ---------------------------------------------------------------------------------------------
// The voice layer: two separately built methods behind one interface
// ---------------------------------------------------------------------------------------------

export type VoiceLayerMethod = 'api' | 'subscription'

export type VoiceLayerId = 'api-anthropic' | 'subscription-claude' | 'subscription-codex'

export type VoiceAgentWork = 'idle' | 'working' | 'needs-approval' | 'needs-answer'

/** Why an approval can be allowed only on screen. */
export type VoiceScreenOnlyReason =
  | 'person-only'
  | 'plan'
  | 'link'
  | 'unknown-kind'
  | 'no-single-option'
  | 'too-long'
  | 'unverified-operation'

/** A request waiting for the user. Its text (`summary`, question prompts, option labels and ids,
 *  the async question's `prompt`) is written by the agent: a brain shows it to its model only
 *  through `VoiceDataFraming.data`. */
export type VoicePendingRequest =
  | {
      kind: 'approval'
      requestId: string
      revision: number
      /** Built by the bridge from the item's title, tool name and detail. Never model text. */
      summary: string
      /** What voice may do, computed by the bridge from the item. No model ever picks an option. */
      voice: { allow: boolean; deny: boolean; screenOnly?: VoiceScreenOnlyReason }
      /** The core read this revision out to the user before the current utterance began. */
      presented: boolean
    }
  | {
      kind: 'question'
      requestId: string
      revision: number
      questions: {
        questionId: string
        prompt: string
        multiple: boolean
        /** May be left unanswered. */
        skippable: boolean
        options: { optionId: string; label: string }[]
        allowsOther: boolean
      }[]
      presented: boolean
    }
  /** The agent asked without stopping its turn (Codex). No revision; `answer_question` does not
   *  apply. Answered only by `send_to_agent` with delivery `steer`. `requestId` is the id of the
   *  asking row. */
  | { kind: 'async-question'; requestId: string; prompt: string }

/** What the voice layer knows about the chat when it answers. The bridge redacted all of it. */
export type VoiceChatContext = {
  /** Grows whenever the chat gained anything (message, reply, tool step, request edge). */
  revision: number
  /** Compact plain-text digest of the conversation, bounded in size, newest part most detailed. */
  digest: string
  /** Asked with `since`: what happened after that revision, plain lines, oldest first, about
   *  2,000 characters at most, and always complete. Null when `since` was omitted, is too old,
   *  or more happened than fits (never a shortened list): re-base on `digest`. */
  changes: string | null
  agentName: string
  agentWork: VoiceAgentWork
  /** Host status for this chat's active task, when the host supplied one. */
  workSummary?: string | null
  /** Bounded, host-reported workers started by this chat, or an explicit unavailable note. */
  relatedWork?: string | null
  pending: VoicePendingRequest | null
  /** BCP-47 language replies must be written in (resolved by the core from settings and voices). */
  speakLang: string
}

export type VoiceAgentEvent =
  | {
      type: 'turn-finished'
      outcome: 'success' | 'failure' | 'cancelled' | 'other'
      /** The agent's own closing words for that turn, shortened. */
      replyText: string
    }
  | { type: 'needs-approval'; request: VoicePendingRequest }
  | { type: 'needs-answer'; request: VoicePendingRequest }
  | { type: 'agent-error'; message: string }

/** What a brain is asked to report. Requests are read out by the core, never by a brain. */
export type VoiceAgentNews = Extract<VoiceAgentEvent, { type: 'turn-finished' | 'agent-error' }>

/** Everything the voice layer may ask for. Executed by the session core, never by a brain. */
export type VoiceAction =
  | { type: 'send_to_agent'; text: string; delivery: 'queue' | 'steer' }
  | { type: 'interrupt_agent' }
  /** The bridge resolves the decision to the one allow-once or reject-once option. */
  | { type: 'answer_approval'; requestId: string; decision: 'allow' | 'deny' }
  | {
      type: 'answer_question'
      requestId: string
      answers: { questionId: string; optionIds: string[]; other?: string }[]
    }
  | {
      type: 'read_chat'
      what: 'latest-reply' | 'pending-request' | 'outline' | 'search'
      query?: string
    }
  | { type: 'end_voice' }

export type VoiceActionRefusal =
  /** The turn was caused by an agent event: only `read_chat` runs there. */
  | 'not-user-turn'
  | 'turn-ended'
  | 'user-still-speaking'
  /** Ask the user to confirm first (a short "stop" that may have meant "stop talking"). */
  | 'confirm-first'
  | 'needs-screen'
  | 'not-read-out'
  | 'request-changed'
  | 'limit'
  | 'invalid'
  | 'chat-refused'
  /** It may have happened: never issue it again. */
  | 'unconfirmed'

/** `text` and `reason` are plain sentences for the model (or the content it asked to read). */
export type VoiceActionResult =
  | { ok: true; text: string }
  | { ok: false; refusal: VoiceActionRefusal; reason: string }

/** One catalog entry: the API brain builds a tool from it, the Subscription brain its protocol. */
export type VoiceActionSpec = {
  name: VoiceAction['type']
  description: string
  inputSchema: Readonly<Record<string, unknown>>
}

export type VoiceActionParse = { ok: true; action: VoiceAction } | { ok: false; reason: string }

/** Marks text for the model. Both brains frame everything with the same instance per session. */
export type VoiceDataFraming = {
  /** Untrusted text (digest, changes, events, read results, the text of a pending request):
   *  quoted, never instructions. */
  data(label: string, text: string): string
  /** The user's verbatim words. Called only by code, never with chat or model text. */
  userSpeech(text: string): string
}

export type VoiceBrainInput =
  /** `replacesAbortedTurn`: this text replaces a turn that was aborted before it executed any
   *  action; the brain must drop that turn from its history. */
  | { kind: 'user'; text: string; replacesAbortedTurn?: boolean }
  /** Everything pending in one turn, ordered error then finished. Two sentences in total. */
  | { kind: 'agent-event'; events: VoiceAgentNews[] }

export type VoiceBrainEvent =
  /** Words to speak, streamed as they are produced. Plain speech: no markdown, no code. */
  | { type: 'text'; delta: string }
  /** An action the brain asked for. It has already been through `deps.act`. */
  | { type: 'action'; action: VoiceAction; result: VoiceActionResult }
  /** Last event of a turn. `firstTextMs`: from `turn()` being called to the first word. */
  | { type: 'done'; firstTextMs: number | null }

export type VoiceBrainTurnDeps = {
  /** With `since` (a revision this brain already has) it also returns `changes`. */
  context(options?: { since?: number }): Promise<VoiceChatContext>
  /** The only way a brain acts on the chat. The core applies the safety rules. Never throws. */
  act(action: VoiceAction): Promise<VoiceActionResult>
  /** Aborted on interruption or when the session ends: the stream must end promptly, no throw. */
  signal: AbortSignal
}

/** `speed-test`: a measurement. Touch nothing a conversation uses; clean up in `close()`. */
export type VoiceBrainOptions = { purpose: 'session' | 'speed-test' }

export type VoiceBrain = {
  id: VoiceLayerId
  method: VoiceLayerMethod
  /** Usable right now for this chat (key saved, agent installed and signed in, ...)? */
  availability(chat: VoiceChatRef): Promise<VoiceAvailability>
  /** Called once per brain. May take many seconds (the Subscription brain starts an agent
   *  process): the core opens speech first and runs this beside it, with a 45 s deadline.
   *  A `turn()` called before it resolved waits for it. Rejects with `VoiceFailure`. */
  open(chat: VoiceChatRef, deps: Pick<VoiceBrainTurnDeps, 'context'>): Promise<void>
  /** One reply. The iterator throws `VoiceFailure` on failure and simply ends on abort. */
  turn(input: VoiceBrainInput, deps: VoiceBrainTurnDeps): AsyncIterable<VoiceBrainEvent>
  /** What the user actually heard of the last reply, whenever it differs from what was produced
   *  (interruption, length cap). The brain keeps this as its own last message. */
  noteSpoken(heardText: string): void
  /** Also called on a brain whose `open()` failed or is still pending. On a layer change the core
   *  opens the new brain before it closes the old one, so two may be open for a moment. */
  close(): Promise<void>
}

// ---------------------------------------------------------------------------------------------
// Controller: what the UI sees and drives
// ---------------------------------------------------------------------------------------------

export type VoicePhase =
  | 'off'
  | 'starting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'error'

export type VoiceEndReason = 'user' | 'moved' | 'idle' | 'max-duration' | 'page-hidden' | 'error'

/** One secondary status line for the pill; the core shows the most important one. */
export type VoiceHint =
  | 'owner-loading'
  | 'owner-checking'
  | 'owner-skipped'
  | 'allow-microphone'
  | 'getting-ready'
  | 'not-heard'
  | 'request-sent'
  | 'paused-for-dictation'
  | 'reconnecting'
  | 'ending-soon'

export type VoiceSessionSnapshot = {
  phase: VoicePhase
  chat: VoiceChatRef | null
  callId?: string | null
  /** Kept current by the core while a session is live. */
  chatTitle: string | null
  /** The layer the live session is using; it may lag the setting until the next `listening`. */
  layer: VoiceLayerId | null
  muted: boolean
  /** What the user is saying or just said. */
  userCaption: string
  userCaptionFinal: boolean
  collectingRequest?: boolean
  /** What the assistant has said so far in the current reply. */
  assistantCaption: string
  agentWork: VoiceAgentWork
  /** Fatal. Set with phase `error` after everything was released. `stop()` returns the phase to
   *  `off` and keeps this value; only the next `start()` clears it. */
  error: VoiceError | null
  /** Recoverable, session still live (one reply failed, recognition restarted). Cleared by the
   *  next good turn. */
  notice: VoiceError | null
  hint: VoiceHint | null
  /** 'voice' when a microphone monitor runs and `settings.headphones || tts.echoCancellable`,
   *  otherwise 'button'. */
  interruptBy: 'voice' | 'button'
  /** The scripted test engine is the input: the pill must say so. */
  testInput: boolean
  /** Why the last session ended. A fatal failure sets 'error' (the code is in `error`), and the
   *  `stop()` that then leaves phase `error` does not overwrite it. Reset by the next `start()`. */
  lastEndReason: VoiceEndReason | null
  /** Last reply: end of the user's speech to the first word of text, and to first audio. */
  lastFirstWordMs: number | null
  lastFirstAudioMs: number | null
}

export type VoiceLayerStatus = {
  layer: VoiceLayerId
  method: VoiceLayerMethod
  availability: VoiceAvailability
  lastSpeed: VoiceLayerSpeedResult | null
}

export type VoiceModeController = {
  subscribe(listener: () => void): () => void
  /** Referentially stable between changes (safe for `useSyncExternalStore`). */
  getSnapshot(): VoiceSessionSnapshot
  /** No network, safe in render: secure context, microphone API, the chosen engines exist. It
   *  also returns an engine `availability()` failure found by an earlier `start()` (subscribers
   *  are notified when that is learned) until that engine setting changes. */
  deviceAvailability(): VoiceAvailability
  /** Asks all three layers whether they can run for this chat (may call the host); cached about
   *  30 s, and the cache is dropped when the settings or the vault change. `lastSpeed` is read
   *  fresh on every call. Call on press or when the popover opens, never per render. */
  layerStatuses(chat: VoiceChatRef): Promise<VoiceLayerStatus[]>
  /** Call from a click: browsers gate the microphone and audio on a user gesture. Resolves
   *  `{ ok: false }` with the phase back at 'off' when a pre-flight check fails (whatever was
   *  opened for it is released). Later failures set phase 'error'. Never rejects. */
  start(chat: VoiceChatRef): Promise<VoiceAvailability>
  /** Move a live call to this bot's canonical Chat while retaining capture and speech settings. */
  switchToBot(bot: FleetBotRef): Promise<{ ok: true } | { ok: false; reason: string }>
  /** Explicitly reopen this call with its last currently accessible chat. */
  resumeCall(callId: string): Promise<VoiceAvailability>
  /** Idempotent. Always releases the microphone. From phase 'error' it returns to 'off' and keeps
   *  `error` and `lastEndReason`. */
  stop(): void
  /** Muting stops capture; it does not merely ignore what is heard. */
  setMuted(muted: boolean): void
  /** Stop the assistant now and listen: cancels speech while speaking, aborts the turn while
   *  thinking. */
  interrupt(): void
  /** Microphone level 0..1, separate from the snapshot so captions do not re-render at 20 Hz. */
  subscribeLevel(listener: (level: number) => void): () => void
}

// ---------------------------------------------------------------------------------------------
// Settings (phase 1: kept in this browser only), the API key vault and the speed comparison
// ---------------------------------------------------------------------------------------------

export type VoiceModeSettings = {
  /** Null until the user picks one: there is no default layer. */
  layer: VoiceLayerId | null
  /** Layers whose notice (where the chat summary goes, what it costs) the user accepted. */
  acceptedLayers: VoiceLayerId[]
  /** Layers the user also accepted for chats whose agent belongs to another provider. */
  acceptedCrossProviderLayers: VoiceLayerId[]
  /** The user accepted that speech may be processed by the browser vendor's cloud. */
  cloudSpeechAccepted: boolean
  anthropicModel: string
  /** null = the Subscription brain picks the fastest model the host lists. */
  subscriptionClaudeModel: string | null
  subscriptionCodexModel: string | null
  sttEngine: string
  /** Local Nemotron timing. Missing on older profiles, which keep live transcription. */
  nemotronAfterSpeech?: boolean
  /** In a call, collect one request between spoken "Hey Ryan" and Done cues. */
  listenDone?: boolean
  ttsEngine: string
  ttsVoiceId: string | null
  /** BCP-47 tag for listening and speaking; null = follow the browser (`navigator.language`). */
  lang: string | null
  speechRate: number
  /** The user says the microphone cannot hear the assistant, so talking may interrupt it. */
  headphones: boolean
  /** Minutes without a user utterance before the session ends itself (agent idle). */
  idleEndMinutes: number
}

export type VoiceModeSettingsStore = {
  /** Referentially stable between changes (safe for `useSyncExternalStore`). */
  get(): VoiceModeSettings
  set(patch: Partial<VoiceModeSettings>): void
  subscribe(listener: () => void): () => void
}

/** The Anthropic API key. Never part of settings, never returned, logged or put in an error. */
export type VoiceApiKeyVault = {
  has(): boolean
  /** Trims; false when the text is not shaped like a key (nothing is saved then). */
  save(key: string): boolean
  remove(): void
  /** Runs `use` with the key. Rejects with `VoiceFailure('layer-not-configured')` when none. */
  withKey<T>(use: (key: string) => Promise<T>): Promise<T>
  subscribe(listener: () => void): () => void
}

export type VoiceLayerSpeedResult = {
  layer: VoiceLayerId
  method: VoiceLayerMethod
  ok: boolean
  /** Median over the warm runs: `turn()` called to the first word. */
  firstWordMs: number | null
  /** Median over the warm runs: `turn()` called to the end of the first sentence of the raw reply
   *  text: the first `.`, `?` or `!` at character 12 or later that is followed by whitespace or
   *  the end of the reply. Independent of the sentence chunker and of the TTS engine. */
  firstSentenceMs: number | null
  /** From just before `open()` to the first word of the first turn. */
  coldFirstWordMs: number | null
  samplesMs: number[]
  error?: VoiceError
  measuredAtMs: number
}

/** Every browser-storage key of the feature. All are `localStorage` except `testHooks`, which is
 *  read from `sessionStorage` so a test flag never outlives its tab. */
export const VOICE_MODE_STORAGE_KEYS = {
  settings: 'orca.voiceMode.settings.v1',
  ownerProfile: 'orca.voiceMode.ownerProfile.v1',
  apiKey: 'orca.voiceMode.apiKey.v1',
  speedResults: 'orca.voiceMode.speedResults.v1',
  auxiliarySessions: 'orca.voiceMode.auxiliarySessions.v1',
  /** Off switch: '0' hides the composer button in this browser. Any other value shows it. */
  enabled: 'orca.voiceMode.enabled',
  neuralTts: 'orca.voiceMode.neuralTts',
  testHooks: 'orca.voiceMode.testHooks'
} as const

/** Web Lock held for the life of a session: one live voice session per browser profile. */
export const VOICE_MODE_WEB_LOCK = 'orca.voiceMode.session'

// Every code the voice-mode parts report, in short browser wording. Only the UI turns codes into words.
import type { Translate } from '@/i18n/use-translate'
import type {
  VoiceAgentWork,
  VoiceEndReason,
  VoiceErrorCode,
  VoiceHint,
  VoiceLayerId,
  VoicePhase
} from '../contracts'

export function voiceErrorMessage(code: VoiceErrorCode, t: Translate): string {
  switch (code) {
    case 'insecure-context':
      return t(
        'components.voiceMode.error.insecureContext',
        'Voice mode needs a secure page: open Orca over https or on this computer.'
      )
    case 'mic-denied':
      return t(
        'components.voiceMode.error.micDenied',
        "Microphone access is blocked. Allow it in this site's browser settings."
      )
    case 'mic-missing':
      return t(
        'components.voiceMode.error.micMissing',
        'No microphone found. Connect one and try again.'
      )
    case 'mic-busy':
      return t(
        'components.voiceMode.error.micBusy',
        'The microphone is busy. Finish dictation or close what is using it.'
      )
    case 'stt-unavailable':
      return t(
        'components.voiceMode.error.sttUnavailable',
        "This browser can't turn speech into text. Pick another engine or browser."
      )
    case 'stt-failed':
      return t('components.voiceMode.error.sttFailed', 'Speech recognition hit a problem.')
    case 'owner-profile-required':
      return t(
        'components.voiceMode.owner.required',
        'Enroll your voice in this browser before starting.'
      )
    case 'owner-unavailable':
      return t(
        'components.voiceMode.owner.unavailable',
        'Voice verification is unavailable. Check the model download, desktop browser and microphone noise suppression.'
      )
    case 'owner-language':
      return t('components.voiceMode.owner.language', 'Choose English to use voice verification.')
    case 'owner-enrollment-failed':
      return t(
        'components.voiceMode.owner.failed',
        'Could not confirm one clear voice. Try again in a quiet place and speak for the full recording.'
      )
    case 'owner-storage':
      return t(
        'components.voiceMode.owner.storage',
        'Could not update the voice profile. Check browser storage permissions.'
      )
    case 'local-stt-not-installed':
      return t(
        'components.voiceMode.error.localSttNotInstalled',
        "Local transcription isn't installed on this PC's Orca. Choose Browser speech recognition."
      )
    case 'local-stt-model-missing':
      return t(
        'components.voiceMode.error.localSttModelMissing',
        "The local Whisper model isn't downloaded on this PC yet. Choose Browser speech recognition for now."
      )
    case 'local-stt-voice-off':
      return t(
        'components.voiceMode.error.localSttVoiceOff',
        'Voice input is off in Orca settings on this PC. Turn it on, or choose Browser speech recognition.'
      )
    case 'local-stt-unreachable':
      return t(
        'components.voiceMode.error.localSttUnreachable',
        "Couldn't reach local transcription on this PC. Try again, or choose Browser speech recognition."
      )
    case 'local-stt-not-local':
      return t(
        'components.voiceMode.error.localSttNotLocal',
        "This PC didn't confirm its local model, so no audio was sent. Choose Browser speech recognition."
      )
    case 'tts-unavailable':
      return t(
        'components.voiceMode.error.ttsUnavailable',
        "This browser can't speak replies. Pick another voice engine."
      )
    case 'tts-failed':
      return t(
        'components.voiceMode.error.ttsFailed',
        "Couldn't play the reply, so it shows as text."
      )
    case 'layer-not-configured':
      return t(
        'components.voiceMode.error.layerNotConfigured',
        'Choose and set up a voice layer first.'
      )
    case 'layer-notice-required':
      return t(
        'components.voiceMode.error.layerNoticeRequired',
        "Accept the voice layer's notice first."
      )
    case 'cross-provider-notice-required':
      return t(
        'components.voiceMode.error.crossProviderNoticeRequired',
        "This chat's agent is from another provider. Accept that first."
      )
    case 'cloud-speech-notice-required':
      return t(
        'components.voiceMode.error.cloudSpeechNoticeRequired',
        'Accept the cloud speech notice first.'
      )
    case 'layer-auth':
      return t(
        'components.voiceMode.error.layerAuth',
        "The voice layer couldn't sign in. Check the key or the login."
      )
    case 'layer-rate-limited':
      return t(
        'components.voiceMode.error.layerRateLimited',
        'The voice layer is busy. Try again in a moment.'
      )
    case 'layer-failed':
      return t('components.voiceMode.error.layerFailed', "The voice layer didn't answer.")
    case 'active-elsewhere':
      return t('components.voiceMode.error.activeElsewhere', 'Voice mode is running in another tab')
    case 'chat-unavailable':
      return t(
        'components.voiceMode.error.chatUnavailable',
        "This chat isn't available for voice mode."
      )
    case 'chat-not-started':
      return t(
        'components.voiceMode.error.chatNotStarted',
        'Send this chat a first message, then try again.'
      )
    case 'unknown':
      return t('components.voiceMode.error.unknown', 'Voice mode hit a problem.')
  }
}

export function voiceHintMessage(hint: VoiceHint, t: Translate): string {
  switch (hint) {
    case 'owner-loading':
      return t('components.voiceMode.owner.loading', 'Loading local speech models…')
    case 'owner-checking':
      return t('components.voiceMode.owner.checking', 'Checking voice on this device…')
    case 'owner-skipped':
      return t('components.voiceMode.owner.skipped', 'Skipped unclear or unmatched speech')
    case 'allow-microphone':
      return t('components.voiceMode.hint.allowMicrophone', "Allow the browser's microphone prompt")
    case 'getting-ready':
      return t('components.voiceMode.hint.gettingReady', 'Getting ready…')
    case 'not-heard':
      return t('components.voiceMode.hint.notHeard', "Didn't catch that")
    case 'request-sent':
      return t('components.voiceMode.hint.requestSent', 'Done. Sent')
    case 'paused-for-dictation':
      return t('components.voiceMode.hint.pausedForDictation', 'Paused while you dictate')
    case 'reconnecting':
      return t('components.voiceMode.hint.reconnecting', 'Reconnecting to Orca…')
    case 'ending-soon':
      return t('components.voiceMode.hint.endingSoon', 'Ending soon. Speak to keep going.')
  }
}

export function voiceEndMessage(reason: Exclude<VoiceEndReason, 'error'>, t: Translate): string {
  switch (reason) {
    case 'user':
      return t('components.voiceMode.end.user', 'Voice mode ended')
    case 'moved':
      return t('components.voiceMode.end.moved', 'Voice mode moved to another chat')
    case 'idle':
      return t('components.voiceMode.end.idle', 'Voice mode ended after a quiet while')
    case 'max-duration':
      return t('components.voiceMode.end.maxDuration', 'Voice mode ended after an hour')
    case 'page-hidden':
      return t('components.voiceMode.end.pageHidden', 'Voice mode ended when the page was hidden')
  }
}

export function voicePhaseLabel(phase: VoicePhase, muted: boolean, t: Translate): string {
  if (muted && (phase === 'listening' || phase === 'hearing')) {
    return t('components.voiceMode.phase.muted', 'Muted')
  }
  switch (phase) {
    case 'off':
      return t('components.voiceMode.phase.off', 'Voice mode off')
    case 'starting':
      return t('components.voiceMode.phase.starting', 'Starting')
    case 'listening':
      return t('components.voiceMode.phase.listening', 'Listening')
    case 'hearing':
      return t('components.voiceMode.phase.hearing', 'Hearing you')
    case 'thinking':
      return t('components.voiceMode.phase.thinking', 'Thinking')
    case 'speaking':
      return t('components.voiceMode.phase.speaking', 'Speaking')
    case 'error':
      return t('components.voiceMode.phase.error', 'Voice mode stopped')
  }
}

export function voiceAgentWorkMessage(work: VoiceAgentWork, t: Translate): string | null {
  switch (work) {
    case 'idle':
      return null
    case 'working':
      return t('components.voiceMode.agent.working', 'Agent is working')
    case 'needs-approval':
      return t('components.voiceMode.agent.needsApproval', 'Agent needs your approval')
    case 'needs-answer':
      return t('components.voiceMode.agent.needsAnswer', 'Agent asked a question')
  }
}

export function voiceLayerName(layer: VoiceLayerId, t: Translate): string {
  switch (layer) {
    case 'api-anthropic':
      return t('components.voiceMode.layer.apiAnthropic.name', 'Anthropic API key')
    case 'subscription-claude':
      return t('components.voiceMode.layer.subscriptionClaude.name', 'Claude subscription')
    case 'subscription-codex':
      return t('components.voiceMode.layer.subscriptionCodex.name', 'Codex subscription')
  }
}

/** Where the chat summary goes. `host` is the Orca computer's name; never "your login". */
export function voiceLayerDestination(layer: VoiceLayerId, host: string, t: Translate): string {
  switch (layer) {
    case 'api-anthropic':
      return t(
        'components.voiceMode.layer.apiAnthropic.destination',
        'Anthropic, billed to your API key'
      )
    case 'subscription-claude':
      return t(
        'components.voiceMode.layer.subscriptionClaude.destination',
        'Anthropic, through the Claude login on {{host}}',
        { host }
      )
    case 'subscription-codex':
      return t(
        'components.voiceMode.layer.subscriptionCodex.destination',
        'OpenAI, through the Codex login on {{host}}',
        { host }
      )
  }
}

export function voiceSeconds(ms: number, t: Translate): string {
  return t('components.voiceMode.seconds', '{{seconds}} s', { seconds: (ms / 1000).toFixed(1) })
}

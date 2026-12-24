import { safeVoiceCallText } from '../../../../../shared/bots/bot-voice-call-history'
import type { FleetBotRef } from '../../../../../shared/bots/bot-fleet-routing'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { VoiceLive, VoiceUtterance } from './voice-live-state'

export function recordVoiceUser(live: VoiceLive, utterance: VoiceUtterance): void {
  const text = safeVoiceCallText(utterance.text)
  if (text && live.callId) {
    live.deps.history?.append(live.callId, {
      kind: 'user',
      id: `user:${utterance.startedAtMs}`,
      atMs: live.deps.clock.now(),
      destination: live.chat,
      text
    })
  }
}

export function recordVoiceAssistant(live: VoiceLive, heard: string): void {
  const text = safeVoiceCallText(heard)
  if (text && live.callId) {
    live.deps.history?.append(live.callId, {
      kind: 'assistant',
      id: createNonSecureContextUuid(),
      atMs: live.deps.clock.now(),
      destination: live.chat,
      text
    })
  }
}

export function recordVoiceTransfer(live: VoiceLive, from: FleetBotRef | null, name: string): void {
  if (live.callId && live.chat.bot) {
    live.deps.history?.append(live.callId, {
      kind: 'transfer',
      id: createNonSecureContextUuid(),
      atMs: live.deps.clock.now(),
      destination: live.chat,
      from,
      to: live.chat.bot,
      name
    })
  }
}

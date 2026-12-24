// `deps.context` for a brain: the bridge's redacted view of the chat, with the two facts only the
// core knows: whether the pending request was read out before this utterance, and the speak
// language.
import type { VoiceChatContext, VoicePendingRequest } from '../contracts'
import type { VoiceLive, VoiceTurn } from './voice-live-state'
import { VoiceFailure } from '../voice-failure'
import { sameFleetBot } from '../../../../../shared/bots/bot-fleet-routing'

function withPresented(
  live: VoiceLive,
  pending: VoicePendingRequest | null,
  turn: VoiceTurn | null
): VoicePendingRequest | null {
  if (!pending || pending.kind === 'async-question') {
    return pending
  }
  const presented = live.ledger.presented(pending, turn?.utterance?.startedAtMs ?? null)
  return { ...pending, presented }
}

export async function voiceTurnContext(
  live: VoiceLive,
  turn: VoiceTurn | null,
  options?: { since?: number }
): Promise<VoiceChatContext> {
  const bridge = live.res.bridge
  if (!bridge) {
    return {
      revision: 0,
      digest: '',
      changes: null,
      agentName: live.chat.agent,
      agentWork: 'idle',
      pending: null,
      speakLang: live.s.speakLang
    }
  }
  await bridge.refreshWork()
  if (live.ended || live.res.bridge !== bridge) {
    throw new VoiceFailure('chat-unavailable')
  }
  const context = bridge.context(options)
  const earlier =
    live.resumedFromHistory && live.callId
      ? live.deps.history
          ?.get(live.callId, (destination) =>
            live.chat.bot
              ? sameFleetBot(destination.bot ?? null, live.chat.bot)
              : destination.sessionId === live.chat.sessionId
          )
          ?.events.filter(
            (event) =>
              event.atMs < live.resumedAtMs && (event.kind === 'user' || event.kind === 'assistant')
          )
          .slice(-10)
      : null
  const previousSpeech = earlier
    ?.map(
      (event) => `${event.kind === 'user' ? 'User' : 'Voice'}: ${'text' in event ? event.text : ''}`
    )
    .join('\n')
    .slice(-1_200)
  return {
    ...context,
    digest: previousSpeech
      ? `${context.digest}\n\nEarlier spoken lines in this same bot's call:\n${previousSpeech}`
      : context.digest,
    pending: withPresented(live, context.pending, turn),
    speakLang: live.s.speakLang
  }
}

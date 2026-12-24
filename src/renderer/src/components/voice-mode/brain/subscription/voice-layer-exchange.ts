// One message to the auxiliary session and the reply that answers it, streamed as speech. A reply in
// which the agent does anything but write root assistant text is poisoned: it is stopped at once.
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { VoiceFailure } from '../../voice-failure'
import { createVoiceLayerReplyParser, type VoiceLayerActionLine } from './voice-layer-action-lines'
import type { VoiceLayerHost, VoiceLayerPresence, VoiceLayerReader } from './voice-layer-host'
import { readVoiceLayerReply, type VoiceLayerReplyView } from './voice-layer-reply-rows'

export type VoiceLayerSession = {
  target: RuntimeClientTarget
  /** The auxiliary session. */
  sessionId: string
  /** The chat voice mode serves: never written to by this brain. */
  attachedChatId: string
  host: VoiceLayerHost
  reader: VoiceLayerReader
  presence: VoiceLayerPresence
}

export type VoiceLayerExchangeEnd =
  | {
      kind: 'ended'
      actions: readonly VoiceLayerActionLine[]
      failed: boolean
      spoke: boolean
      ignoredLines: number
    }
  | { kind: 'aborted' }

export const VOICE_LAYER_CLOSED_DETAIL = 'voice layer chat was closed'
export const VOICE_LAYER_POISON_DETAIL = 'voice layer used its own tools'

export function voiceLayerClosedFailure(): VoiceFailure {
  return new VoiceFailure('layer-failed', VOICE_LAYER_CLOSED_DETAIL)
}

export function voiceLayerPoisonFailure(): VoiceFailure {
  return new VoiceFailure('layer-failed', VOICE_LAYER_POISON_DETAIL)
}

/** Rejects what the agent asked for, then stops its turn (its process ends; the next send restarts it). */
async function quarantine(session: VoiceLayerSession, view: VoiceLayerReplyView): Promise<void> {
  const { host, target, sessionId, reader } = session
  for (const prompt of view.pendingPrompts) {
    try {
      await host.rejectPrompt(target, sessionId, reader.state().fence, prompt)
    } catch (error) {
      console.warn('[voice-layer] could not reject a request of the voice layer', error)
    }
  }
  try {
    await host.stop(target, sessionId, reader.state().fence)
  } catch (error) {
    console.warn('[voice-layer] could not stop the voice layer turn', error)
  }
}

export function assertNotAttachedChat(
  session: Pick<VoiceLayerSession, 'sessionId' | 'attachedChatId'>
): void {
  if (session.sessionId === session.attachedChatId) {
    throw new VoiceFailure('layer-failed', 'voice layer session is the attached chat')
  }
}

export async function* runVoiceLayerExchange(args: {
  session: VoiceLayerSession
  text: string
  marker: string
  signal?: AbortSignal
  onSent?: () => void
  onPoison: (reason: string) => void
  /** A reply may still be running (the last exchange was aborted): the message is queued behind it
   *  and placed by its own row only. A steer would let the cut reply's rows land after our own row. */
  ownRowOnly?: boolean
}): AsyncGenerator<string, VoiceLayerExchangeEnd> {
  const { session, signal } = args
  assertNotAttachedChat(session)
  if (session.presence.gone()) {
    throw voiceLayerClosedFailure()
  }
  const sent = await session.host.send(
    session.target,
    session.sessionId,
    args.text,
    session.reader.state().fence,
    args.ownRowOnly === true
  )
  args.onSent?.()
  const parser = createVoiceLayerReplyParser(args.marker)
  let fed = ''
  let spoke = false
  for (;;) {
    if (signal?.aborted) {
      return { kind: 'aborted' }
    }
    if (session.presence.gone()) {
      throw voiceLayerClosedFailure()
    }
    const seen = session.reader.version()
    const view = readVoiceLayerReply(session.reader.state(), sent, {
      ownRowOnly: args.ownRowOnly === true
    })
    if (view.poison !== null) {
      args.onPoison(view.poison)
      await quarantine(session, view)
      throw voiceLayerPoisonFailure()
    }
    if (view.text.length > fed.length && view.text.startsWith(fed)) {
      const speech = parser.push(view.text.slice(fed.length))
      fed = view.text
      if (speech.length > 0) {
        spoke ||= speech.trim().length > 0
        yield speech
      }
    }
    if (view.ended) {
      const tail = parser.end()
      if (tail.length > 0) {
        spoke ||= tail.trim().length > 0
        yield tail
      }
      return {
        kind: 'ended',
        actions: parser.actions(),
        failed: view.failed,
        spoke,
        ignoredLines: parser.ignoredLines()
      }
    }
    await session.reader.changedSince(seen, signal)
  }
}

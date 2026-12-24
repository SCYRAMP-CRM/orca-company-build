// The brain's own read of its auxiliary session, for the whole voice session. Unlike the chat pane's
// read it always says it is shown, so live text keeps arriving while the document is hidden, and it
// applies every frame at once instead of waiting on a timer a hidden page throttles.
import {
  AGENT_SESSION_LIVE_TEXT_VIEWER_RUNTIME_CAPABILITY,
  AGENT_SESSION_TEXT_APPEND_RUNTIME_CAPABILITY
} from '../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { startStructuredAgentSessionLiveRead } from '../../../../../../shared/agent-session/view/live-read/structured-agent-session-live-read'
import {
  EMPTY_STRUCTURED_AGENT_SESSION,
  reduceStructuredAgentSession,
  type StructuredAgentSessionAction,
  type StructuredAgentSessionState
} from '../../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { structuredAgentSessionHostSupports } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-support'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { subscribeStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-subscriptions'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import type { VoiceLayerReader } from './voice-layer-host'

let savedTextFallbackLogged = false

export function startVoiceLayerLiveRead(
  target: RuntimeClientTarget,
  sessionId: string
): VoiceLayerReader {
  let state: StructuredAgentSessionState = EMPTY_STRUCTURED_AGENT_SESSION
  let version = 0
  let stopped = false
  const waiters = new Set<() => void>()
  const wake = (): void => {
    for (const resolve of Array.from(waiters)) {
      resolve()
    }
  }
  const apply = (action: StructuredAgentSessionAction): void => {
    state = reduceStructuredAgentSession(state, action)
    version += 1
    wake()
  }
  const textAppend = structuredAgentSessionHostSupports(
    target,
    AGENT_SESSION_TEXT_APPEND_RUNTIME_CAPABILITY
  ).catch(() => false)
  const viewer = structuredAgentSessionHostSupports(
    target,
    AGENT_SESSION_LIVE_TEXT_VIEWER_RUNTIME_CAPABILITY
  ).catch(() => false)
  const liveText = Promise.all([textAppend, viewer]).then(([append, shown]) => {
    if ((!append || !shown) && !savedTextFallbackLogged) {
      savedTextFallbackLogged = true
      console.info(
        '[voice-layer] the host lacks live reply text; replies arrive whole when each turn ends'
      )
    }
    return append && shown
  })
  let flushRead = (): void => {}
  const read = startStructuredAgentSessionLiveRead({
    sessionId,
    applyEvent: (event, options) => apply({ type: 'event', event, ...options }),
    applyRequests: apply,
    applyError: (message) => console.warn('[voice-layer] read failed', message),
    getCursor: () => state.cursor,
    onContactLost: () => {},
    onHistoryReadInvalidated: () => {},
    textAppend: textAppend.then((supported) => (supported ? { textAppend: 1 as const } : null)),
    liveTextViewer: {
      supported: viewer,
      shown: () => true,
      subscribeShown: () => () => {},
      setShown: (viewerId, shown, seq) =>
        callStructuredAgentSession(target, 'agentSession.liveTextShown', {
          sessionId,
          viewerId,
          shown,
          seq
        })
    },
    readCurrentRequests: (request) =>
      callStructuredAgentSession(target, 'agentSession.currentRequests', request),
    subscribeRetryNow: (retry) =>
      target.kind === 'environment'
        ? subscribeRuntimeHostContactRegained(target.environmentId, retry)
        : () => {},
    subscribe: (params, onEvent, onError, onClose) =>
      subscribeStructuredAgentSession(
        target,
        params,
        (event, runtimeId) => {
          onEvent(event, runtimeId)
          // Apply now: the coalescer's timer is throttled to seconds in a hidden page.
          flushRead()
        },
        onError,
        onClose
      )
  })
  flushRead = read.flush
  return {
    state: () => state,
    version: () => version,
    changedSince: (seen, signal) =>
      version !== seen || stopped || signal?.aborted
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            const done = (): void => {
              waiters.delete(done)
              signal?.removeEventListener('abort', done)
              resolve()
            }
            waiters.add(done)
            signal?.addEventListener('abort', done, { once: true })
          }),
    liveText: () => liveText,
    wake,
    stop: () => {
      stopped = true
      read.dispose()
      wake()
    }
  }
}

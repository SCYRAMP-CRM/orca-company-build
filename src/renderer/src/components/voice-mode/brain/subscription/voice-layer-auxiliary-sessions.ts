// Imported by the main bundle (the composer button's chat lookup and the attention dispatch), so
// keep this module tiny.
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { VOICE_MODE_STORAGE_KEYS } from '../../contracts'
import { carriesVoiceLayerName } from './voice-layer-name'
import { readVoiceLayerRegistry } from './voice-layer-registry'

export { VOICE_LAYER_CHAT_NAME } from './voice-layer-name'

/** Auxiliary sessions owned by a live brain of this page; orphan cleanup never touches these. */
const liveSessionIds = new Set<string>()

export function holdLiveVoiceLayerSession(sessionId: string): void {
  liveSessionIds.add(sessionId)
}

export function releaseLiveVoiceLayerSession(sessionId: string): void {
  liveSessionIds.delete(sessionId)
}

export function isLiveVoiceLayerSession(sessionId: string): boolean {
  return liveSessionIds.has(sessionId)
}

/**
 * Synchronous. True for a session this page created as a voice layer, and for one whose user-set
 * name in the host's status feed is the reserved name. Voice mode is never offered on such a chat
 * and its turns raise no attention.
 */
export function isVoiceLayerAuxiliarySession(
  sessionId: string,
  target: RuntimeClientTarget | null
): boolean {
  return voiceLayerSessionMatch(sessionId, target) !== null
}

/** 'owned': this page made it (live or in the registry). 'named': only its name says so, which a
 *  user can also type: such a match must not silence the chat's prompts (review MIN-40, MIN-11). */
export function voiceLayerSessionMatch(
  sessionId: string,
  target: RuntimeClientTarget | null
): 'owned' | 'named' | null {
  if (liveSessionIds.has(sessionId)) {
    return 'owned'
  }
  if (readVoiceLayerRegistry().some((entry) => entry.sessionId === sessionId)) {
    return 'owned'
  }
  if (!target) {
    return null
  }
  const feed = getStructuredAgentSessionStatusFeed(target)
  return carriesVoiceLayerName(feed.getSnapshot().get(sessionId)) ||
    carriesVoiceLayerName(feed.getNamingSnapshot().get(sessionId))
    ? 'named'
    : null
}

// The Subscription layer's measurement harness, loadable only while this tab has the voice-mode test flag.
try {
  if (
    typeof window !== 'undefined' &&
    window.sessionStorage.getItem(VOICE_MODE_STORAGE_KEYS.testHooks) === '1'
  ) {
    Reflect.set(window, '__orcaVoiceLayerBench', () => import('./dev-bench/voice-layer-bench'))
  }
} catch {
  // Storage blocked: no harness.
}

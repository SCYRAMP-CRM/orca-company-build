// Loaded by the session core through a lazy `import()`.
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import type { VoiceChatRef } from '../../contracts'
import { isLiveVoiceLayerSession } from './voice-layer-auxiliary-sessions'
import { voiceLayerHostCalls } from './voice-layer-host-calls'
import { sweepVoiceLayerOrphans } from './voice-layer-orphan-sweep'
import { readVoiceLayerRegistry, removeVoiceLayerRegistryEntry } from './voice-layer-registry'

/** How long to wait for the host's first status snapshot when the feed was not running yet. */
const FEED_SNAPSHOT_WAIT_MS = 3_000

async function feedSessions(target: RuntimeClientTarget): Promise<AgentSessionStatusSummary[]> {
  const feed = getStructuredAgentSessionStatusFeed(target)
  const stop = feed.activate()
  try {
    if (feed.getSnapshot().size === 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, FEED_SNAPSHOT_WAIT_MS)
        const unsubscribe = feed.subscribe(done)
        function done(): void {
          clearTimeout(timer)
          unsubscribe()
          resolve()
        }
      })
    }
    const names = feed.getNamingSnapshot()
    return [...feed.getSnapshot().values()].map((summary) => {
      const naming = names.get(summary.sessionId)
      return naming && summary.conversationName === undefined
        ? {
            ...summary,
            ...(naming.conversationName ? { conversationName: naming.conversationName } : {}),
            ...(naming.conversationNameSource
              ? { conversationNameSource: naming.conversationNameSource }
              : {})
          }
        : summary
    })
  } finally {
    stop()
  }
}

/**
 * Closes and deletes auxiliary voice-layer sessions that no live brain of this page owns (left by
 * a crash or a reload). The core calls it after taking the voice-mode Web Lock, on every start and
 * every speed test, whatever the layer. Never rejects: a failure is logged.
 */
export async function cleanUpVoiceLayerOrphans(chat: VoiceChatRef): Promise<void> {
  try {
    const report = await sweepVoiceLayerOrphans(chat, {
      host: voiceLayerHostCalls,
      registry: readVoiceLayerRegistry,
      isLive: isLiveVoiceLayerSession,
      removeEntry: removeVoiceLayerRegistryEntry,
      feedSessions,
      now: Date.now
    })
    if (report.deleted.length > 0 || report.kept.length > 0 || report.foreignKept.length > 0) {
      console.info('[voice-layer] orphan cleanup', report)
    }
  } catch (error) {
    console.warn('[voice-layer] orphan cleanup failed', error)
  }
}

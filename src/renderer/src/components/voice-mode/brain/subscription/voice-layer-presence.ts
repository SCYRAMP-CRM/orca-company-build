// Notices the auxiliary session disappearing: the status feed drops its record, or its tab leaves the
// workspace (the user closed the "Orca voice layer" tab).
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { useAppStore } from '@/store/index'
import type { VoiceLayerPresence } from './voice-layer-host'

export function watchVoiceLayerPresence(args: {
  target: RuntimeClientTarget
  worktreeId: string
  sessionId: string
  onGone: () => void
}): VoiceLayerPresence {
  const { target, worktreeId, sessionId } = args
  const feed = getStructuredAgentSessionStatusFeed(target)
  const stopFeed = feed.activate()
  let seenRecord = false
  let seenTab = false
  let gone = false
  let stopped = false
  const markGone = (): void => {
    if (gone || stopped) {
      return
    }
    gone = true
    args.onGone()
  }
  const checkRecord = (): void => {
    const present = feed.getSnapshot().has(sessionId)
    seenRecord ||= present
    if (seenRecord && !present) {
      markGone()
    }
  }
  const checkTab = (): void => {
    const tabs = useAppStore.getState().unifiedTabsByWorktree[worktreeId] ?? []
    const present = tabs.some(
      (tab) => tab.contentType === 'agent-session' && tab.entityId === sessionId
    )
    seenTab ||= present
    if (seenTab && !present) {
      markGone()
    }
  }
  const stopSession = feed.subscribeSession(sessionId, checkRecord)
  const stopTabs = useAppStore.subscribe((state, previous) => {
    if (state.unifiedTabsByWorktree !== previous.unifiedTabsByWorktree) {
      checkTab()
    }
  })
  checkRecord()
  checkTab()
  return {
    gone: () => gone,
    stop: () => {
      stopped = true
      stopSession()
      stopTabs()
      stopFeed()
    }
  }
}

// What a live session watches beside the turn loop: mute and the dictation hold (both stop
// capture), the page leaving, the chat's tab and title, and the bridge's own signals.
import { toVoiceError } from '../voice-failure'
import { discardListenRequest } from './voice-listen-done'
import type { VoiceLive } from './voice-live-state'
import { onBridgeEvent } from './voice-units'
import { VOICE_LINES } from './voice-spoken-lines'

/** Pause or resume capture: muted or dictation holding means the microphone is closed. */
export function applyCapture(live: VoiceLive): void {
  const { res, s } = live
  if (live.ended) {
    return
  }
  const paused = s.muted || s.dictationHold
  if (paused) {
    discardListenRequest(live)
    res.stt?.pause()
    if (res.monitor && res.monitorRunning) {
      res.monitor.stop()
      res.monitorRunning = false
    }
    return
  }
  // The monitor first: its start() announces the coming track, so the recogniser waits for it
  // instead of opening a capture of its own (review MIN-16).
  const monitor = res.monitor
  if (monitor && !res.monitorRunning) {
    res.monitorRunning = true
    monitor.start().catch((thrown: unknown) => live.ops.fatal(toVoiceError(thrown)))
  }
  res.stt?.resume()
}

/** Mute or a dictation hold set while the session was starting: capture stays closed once the
 *  recogniser exists (review MAJ-17). The monitor may have finished opening after an earlier stop. */
export function closeCaptureIfHeld(live: VoiceLive): void {
  const { res, s } = live
  if (s.gated && res.sttEngine.verifiedInputOnly) {
    res.stt?.gate(true)
  }
  if (!s.muted && !s.dictationHold) {
    return
  }
  res.stt?.pause()
  if (res.monitor) {
    res.monitor.stop()
    res.monitorRunning = false
  }
}

function watchDictation(live: VoiceLive): () => void {
  const { dictation } = live.deps
  return dictation.subscribe(() => {
    const hold = dictation.state() !== 'idle'
    if (hold === live.s.dictationHold || live.ended) {
      return
    }
    live.s.dictationHold = hold
    const hint = live.store.get().hint
    if (hold) {
      live.store.patch({ hint: 'paused-for-dictation' })
    } else if (hint === 'paused-for-dictation') {
      live.store.patch({ hint: null })
    }
    applyCapture(live)
    if (!hold) {
      live.ops.dispatch()
    }
  })
}

function watchPage(live: VoiceLive): () => void {
  const { platform } = live.deps
  const stopExit = platform.onPageExit(() => live.ops.end('page-hidden'))
  const touch = platform.isTouchDevice()
  const stopVisibility = platform.onVisibilityChange((visible) => {
    if (!visible && touch) {
      live.ops.end('page-hidden')
    } else if (visible) {
      live.res.bridge?.reconcile()
      live.ops.tick()
    }
  })
  return () => {
    stopExit()
    stopVisibility()
  }
}

function watchChat(live: VoiceLive): () => void {
  const { chats } = live.deps
  return chats.subscribe(() => {
    if (live.ended) {
      return
    }
    live.store.patch({ chatTitle: chats.title(live.chat) })
    live.res.bridge?.isGone()
  })
}

export function watchBridge(live: VoiceLive): (() => void)[] {
  const bridge = live.res.bridge
  if (!bridge) {
    return []
  }
  const active = (): boolean => !live.ended && live.res.bridge === bridge
  return [
    bridge.subscribeEvents((event) => {
      if (active()) {
        onBridgeEvent(live, event)
      }
    }),
    bridge.subscribeGone(() => {
      if (active()) {
        live.ops.fatal({ code: 'chat-unavailable' })
      }
    }),
    bridge.subscribeReset(() => {
      if (active()) {
        live.ledger.clear()
        live.s.lastReadout = null
      }
    }),
    bridge.subscribeAgentWork(() => {
      if (active()) {
        live.store.patch({ agentWork: bridge.agentWork() })
      }
    }),
    bridge.subscribeConnection((state) => {
      if (!active()) {
        return
      }
      live.s.connectionLost = state === 'lost'
      if (state === 'lost') {
        live.store.patch({ hint: 'reconnecting' })
        if (!live.s.saidLostConnection) {
          live.s.saidLostConnection = true
          live.ops.speakLine(VOICE_LINES.lostConnection)
        }
      } else if (live.store.get().hint === 'reconnecting') {
        live.store.patch({ hint: null })
      }
    })
  ]
}

/** Everything is released by the session's disposers. */
export function watchLive(live: VoiceLive): (() => void)[] {
  return [watchDictation(live), watchPage(live), watchChat(live), ...watchBridge(live)]
}

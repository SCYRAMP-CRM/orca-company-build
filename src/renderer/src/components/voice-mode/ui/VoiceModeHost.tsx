import { useEffect, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useVoiceEndNotice } from './use-voice-end-notice'
import { useVoiceModeKeys } from './use-voice-mode-keys'
import {
  getVoiceModeSettingsRequest,
  subscribeVoiceModeSettingsRequest
} from './voice-mode-settings-request'
import { isVoiceSessionLive, useVoiceModeSources, useVoiceSnapshot } from './voice-mode-sources'
import { VoiceModeEndPill, VoiceModePill } from './VoiceModePill'
import { VoiceModeSettingsPopover } from './VoiceModeSettingsPopover'
import { watchVoiceFleetLead } from '../session/voice-fleet-port'
import { useVoiceBarSlot } from './use-voice-bar-slot'
import { useVoiceBarPlacement } from './use-voice-bar-placement'

/** Mounted once at the app root: the live pill, and the settings popover in every phase. */
export function VoiceModeHost(): React.JSX.Element {
  const { controller } = useVoiceModeSources()
  const snapshot = useVoiceSnapshot()
  const live = isVoiceSessionLive(snapshot.phase)
  const ended = useVoiceEndNotice(controller)
  const slot = useVoiceBarSlot(snapshot.chat)
  const { floating, panelRef, point, width, onPointerDown, onHandleKeyDown, dock } =
    useVoiceBarPlacement()
  const request = useSyncExternalStore(
    subscribeVoiceModeSettingsRequest,
    getVoiceModeSettingsRequest
  )
  useVoiceModeKeys(controller, live)
  useEffect(() => watchVoiceFleetLead(), [])
  // The controller never leaves `error` by itself; the message keeps showing from what stop() keeps.
  useEffect(() => {
    if (snapshot.phase === 'error') {
      controller.stop()
    }
  }, [controller, snapshot.phase])

  const inline = floating || slot !== null
  const pill = live ? (
    <VoiceModePill
      snapshot={snapshot}
      inline={inline}
      floating={floating}
      onScreen={!floating && slot?.dataset.voiceModeSlot === snapshot.chat?.tabId}
      onDragStart={onPointerDown}
      onDragKeyDown={onHandleKeyDown}
      onDock={dock}
    />
  ) : snapshot.phase === 'error' ? (
    <VoiceModeEndPill
      notice={{ reason: 'error', error: snapshot.error }}
      chat={snapshot.chat}
      inline={inline}
      floating={floating}
      onDismiss={() => {}}
    />
  ) : ended.notice ? (
    <VoiceModeEndPill
      notice={ended.notice}
      chat={snapshot.chat}
      inline={inline}
      floating={floating}
      onDismiss={ended.dismiss}
    />
  ) : null
  const positioned =
    pill && floating ? (
      <div
        ref={panelRef}
        data-voice-mode-floating=""
        className="scrollbar-sleek fixed z-50 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto"
        style={{ left: point.left, top: point.top, width }}
      >
        {pill}
      </div>
    ) : pill && slot ? (
      createPortal(pill, slot)
    ) : (
      pill
    )

  return (
    <>
      {floating && positioned ? createPortal(positioned, document.body) : positioned}
      {request ? <VoiceModeSettingsPopover key={request.serial} request={request} /> : null}
    </>
  )
}

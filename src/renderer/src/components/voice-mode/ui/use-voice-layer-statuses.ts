import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useStructuredAgentSessionHostLabel } from '@/components/native-chat/pane/ownership/use-structured-agent-session-host-label'
import type { VoiceChatRef, VoiceLayerStatus, VoiceModeController } from '../contracts'

/**
 * The three layers' readiness for `chat`, asked when the popover opens and again on `refresh()`
 * (after a key change, an Accept or a speed run), never per render.
 */
export function useVoiceLayerStatuses(
  controller: VoiceModeController,
  chat: VoiceChatRef
): { statuses: VoiceLayerStatus[] | null; refresh: () => void } {
  const [statuses, setStatuses] = useState<VoiceLayerStatus[] | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let current = true
    controller.layerStatuses(chat).then(
      (next) => {
        if (current) {
          setStatuses(next)
        }
      },
      () => {
        if (current) {
          setStatuses([])
        }
      }
    )
    return () => {
      current = false
    }
  }, [controller, chat, revision])
  return { statuses, refresh: () => setRevision((value) => value + 1) }
}

/** The Orca computer's name for a sentence; a paired server without a name reads generically. */
export function useVoiceHostName(chat: VoiceChatRef): string {
  const t = useTranslate()
  const label = useStructuredAgentSessionHostLabel(chat.target)
  return chat.target.kind === 'environment' && label
    ? label
    : t('components.voiceMode.layer.orcaComputer', 'the Orca computer')
}

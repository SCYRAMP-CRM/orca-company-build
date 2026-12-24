import { defineFixture } from '../../../../component-fixtures/component-fixture'
import {
  STAND_IN_VOICE_CHAT,
  VoiceModeStandInScope,
  standInLiveSnapshot,
  type VoiceModeStandInOptions
} from '../../../voice-mode/ui/dev-stand-ins/VoiceModeStandInScope'
import { NativeChatDictationButton } from './NativeChatDictationButton'
import { NativeChatVoiceModeButton } from './NativeChatVoiceModeButton'

// Dev-only: the voice-mode button beside the microphone, in each of its states.
const noop = (): void => {}

function button(
  options: VoiceModeStandInOptions & { dictating?: boolean; tooltip?: boolean } = {}
) {
  const { dictating = false, tooltip = false, ...standIn } = options
  return defineFixture({
    width: 260,
    render: () => (
      <VoiceModeStandInScope options={standIn}>
        <div className="flex items-center gap-2 pt-10 text-chat-foreground-faint">
          <NativeChatDictationButton
            disabled={false}
            isDictating={dictating}
            isHoldMode={false}
            onToggle={noop}
            onHoldStart={noop}
            onHoldEnd={noop}
          />
          <NativeChatVoiceModeButton disabled={dictating} />
        </div>
      </VoiceModeStandInScope>
    ),
    // Hover opens the tooltip, which says what a press would do or why it can't.
    interact: tooltip
      ? async (frame) => {
          frame
            .querySelector('button[aria-pressed]')
            ?.parentElement?.dispatchEvent(
              new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })
            )
          await new Promise((resolve) => setTimeout(resolve, 900))
        }
      : undefined
  })
}

export const start = button({ tooltip: true })
export const activeHere = button({ snapshot: standInLiveSnapshot({}), tooltip: true })
export const activeInAnotherChat = button({
  snapshot: standInLiveSnapshot({}, { ...STAND_IN_VOICE_CHAT, sessionId: 'other-session' }),
  tooltip: true
})
export const blocked = button({
  device: { ok: false, error: { code: 'insecure-context' } },
  tooltip: true
})
export const whileDictating = button({ dictating: true })

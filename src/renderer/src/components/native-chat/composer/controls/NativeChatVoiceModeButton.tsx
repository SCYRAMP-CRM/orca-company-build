import { ChevronDown, Phone, PhoneForwarded, PhoneOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useVoiceModeButton } from '../../../voice-mode/ui/use-voice-mode-button'
import { voiceErrorMessage } from '../../../voice-mode/ui/voice-mode-words'

/**
 * The composer and the fleet share a single call through the voice-mode controller.
 */
export function NativeChatVoiceModeButton({
  disabled
}: {
  /** Dictation is recording: one microphone, so voice mode waits. */
  disabled: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useVoiceModeButton()
  if (!state) {
    return null
  }
  const { mode, blocked, press, openSettings } = state
  const active = mode === 'active-here'
  const moving = mode === 'active-elsewhere'
  const Icon = active ? PhoneOff : moving ? PhoneForwarded : Phone
  const caption = active
    ? t('components.native-chat.composer.endVoiceMode', 'End call')
    : moving
      ? t('components.native-chat.composer.moveCall', 'Move call')
      : t('components.native-chat.composer.startVoiceMode', 'Call')
  const settingsLabel = t('components.voiceMode.settings.title', 'Voice mode settings')
  const label = disabled
    ? t(
        'components.native-chat.composer.voiceModeAfterDictation',
        'Finish dictation to use voice mode'
      )
    : blocked
      ? voiceErrorMessage(blocked, t)
      : moving
        ? t('components.native-chat.composer.moveVoiceMode', 'Move call to this chat')
        : caption
  return (
    <span className="inline-flex items-center">
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A disabled button gets no pointer events, so the wrapper carries the hover. */}
          <span className="relative inline-flex">
            <Button
              type="button"
              variant={active ? 'secondary' : 'outline'}
              size="toolbar"
              aria-label={label}
              aria-pressed={active}
              disabled={disabled}
              onClick={(event) => {
                if (event.detail <= 1) {
                  press(event.currentTarget)
                }
              }}
              className="min-w-8 pointer-coarse:h-11 pointer-coarse:min-w-11"
            >
              <Icon className="size-4" />
              <span data-composer-label="">{caption}</span>
            </Button>
            {blocked && !disabled ? (
              <span
                aria-hidden
                className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-status-warning"
              />
            ) : mode === 'active-elsewhere' && !disabled ? (
              <span
                aria-hidden
                className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-current"
              />
            ) : null}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      {openSettings && !disabled ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={settingsLabel}
              aria-haspopup="dialog"
              onClick={(event) => openSettings(event.currentTarget)}
              className="pointer-coarse:size-11"
            >
              <ChevronDown className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {settingsLabel}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  )
}

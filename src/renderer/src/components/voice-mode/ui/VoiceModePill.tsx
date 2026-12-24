import {
  AudioLines,
  CircleAlert,
  GripVertical,
  Hand,
  Mic,
  MicOff,
  PanelTop,
  Settings2,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DictationPillShell } from '@/components/dictation/DictationPillShell'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { VoiceChatRef, VoiceSessionSnapshot } from '../contracts'
import { VoicePillChatTitle } from './voice-pill-chat-title'
import { useVoicePillAnchor } from './use-voice-pill-anchor'
import { VOICE_PILL_ATTRIBUTE } from './use-voice-mode-keys'
import type { VoiceEndNotice } from './use-voice-end-notice'
import { openVoiceModeSettings } from './voice-mode-settings-request'
import { useVoiceModeSources, useVoiceSettings } from './voice-mode-sources'
import { OWNER_ENGINE } from '../speech/owner/owner-profile'
import { VoiceCaption, VoiceLevelGlyph, VoicePillButton } from './voice-pill-parts'
import {
  voiceAgentWorkMessage,
  voiceEndMessage,
  voiceErrorMessage,
  voiceHintMessage,
  voicePhaseLabel
} from './voice-mode-words'

const pillAttributes = { [VOICE_PILL_ATTRIBUTE]: '' }

/** The live session: its state, what it hears and says, and its controls. */
export function VoiceModePill({
  snapshot,
  inline = false,
  floating = false,
  onScreen = false,
  onDragStart,
  onDragKeyDown,
  onDock
}: {
  snapshot: VoiceSessionSnapshot
  inline?: boolean
  floating?: boolean
  onScreen?: boolean
  onDragStart: (event: React.PointerEvent<HTMLButtonElement>) => void
  onDragKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void
  onDock: () => void
}) {
  const t = useTranslate()
  const { controller } = useVoiceModeSources()
  const { sttEngine, listenDone } = useVoiceSettings()
  const anchor = useVoicePillAnchor(inline ? null : snapshot.chat)
  const { phase, muted, chat } = snapshot
  const interruptible = phase === 'speaking' || phase === 'thinking'
  const label =
    listenDone && !muted && snapshot.collectingRequest
      ? t('components.voiceMode.speech.sayDone', 'Say “Done” to send')
      : listenDone && !muted && (phase === 'listening' || phase === 'hearing')
        ? t('components.voiceMode.speech.sayListen', 'Say “Hey Ryan” to start')
        : voicePhaseLabel(phase, muted, t)
  // Most important first: a narrow pill cuts the end of the line.
  const secondary = [
    snapshot.testInput ? t('components.voiceMode.pill.testInput', 'Test input') : null,
    sttEngine === OWNER_ENGINE ? t('components.voiceMode.owner.pill', 'My voice filter') : null,
    snapshot.notice
      ? voiceErrorMessage(snapshot.notice.code, t)
      : snapshot.hint
        ? voiceHintMessage(snapshot.hint, t)
        : null,
    interruptible && snapshot.interruptBy === 'button'
      ? t('components.voiceMode.pill.escToInterrupt', 'Press Esc to interrupt')
      : null,
    voiceAgentWorkMessage(snapshot.agentWork, t)
  ]
    .filter((part) => part !== null)
    .join(' · ')
  return (
    <DictationPillShell
      anchor={anchor}
      inline={inline}
      testId="voice-mode-pill"
      className={cn(
        '@container h-auto min-h-10 min-w-0 flex-col items-stretch gap-0 py-1',
        inline &&
          !floating &&
          'mx-auto w-full max-w-[27.5rem] rounded-none border-x-0 border-t-0 bg-background shadow-none backdrop-blur-none transition-none starting:translate-y-0 starting:opacity-100',
        floating &&
          'w-full rounded-xl border bg-popover/95 shadow-floating transition-none starting:translate-y-0 starting:opacity-100'
      )}
    >
      <div {...pillAttributes} className="contents">
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {secondary ? `${label}. ${secondary}` : label}
        </span>
        <div className="flex min-h-6 min-w-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-voice-bar-handle=""
                aria-label={t('components.voiceMode.pill.move', 'Drag voice panel')}
                onPointerDown={onDragStart}
                onKeyDown={onDragKeyDown}
                className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing pointer-coarse:size-9"
              >
                <GripVertical className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {t('components.voiceMode.pill.move', 'Drag voice panel')}
            </TooltipContent>
          </Tooltip>
          <div className="min-w-0 flex-1">
            {chat ? (
              <VoicePillChatTitle chat={chat} title={snapshot.chatTitle} onScreen={onScreen} />
            ) : null}
          </div>
          {floating ? (
            <VoicePillButton
              label={t('components.voiceMode.pill.resetPosition', 'Reset panel position')}
              onClick={onDock}
            >
              <PanelTop className="size-3.5" />
            </VoicePillButton>
          ) : null}
        </div>
        <div className="flex min-h-8 items-center gap-1.5">
          <VoicePillButton
            label={t('components.voiceMode.pill.end', 'End voice mode')}
            onClick={() => controller.stop()}
          >
            <X className="size-3.5" />
          </VoicePillButton>
          <VoiceLevelGlyph
            controller={controller}
            active={!muted && (phase === 'listening' || phase === 'hearing')}
            yieldsWhenNarrow={interruptible}
          />
          <span aria-hidden className="flex min-w-0 flex-1 flex-col overflow-hidden leading-tight">
            <span className="truncate">{label}</span>
            {secondary ? (
              <span className="truncate text-xs text-muted-foreground">{secondary}</span>
            ) : null}
          </span>
          {snapshot.collectingRequest ? (
            <VoicePillButton
              label={t('components.voiceMode.speech.discardRequest', 'Discard voice request')}
              onClick={() => controller.interrupt()}
            >
              <Hand className="size-3.5" />
            </VoicePillButton>
          ) : interruptible ? (
            <VoicePillButton
              label={t('components.voiceMode.pill.interrupt', 'Interrupt')}
              onClick={() => controller.interrupt()}
            >
              <Hand className="size-3.5" />
            </VoicePillButton>
          ) : null}
          <VoicePillButton
            label={
              muted
                ? t('components.voiceMode.pill.unmute', 'Turn microphone on')
                : t('components.voiceMode.pill.mute', 'Turn microphone off')
            }
            pressed={muted}
            onClick={() => controller.setMuted(!muted)}
          >
            {muted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          </VoicePillButton>
          {chat ? (
            <VoicePillButton
              label={t('components.voiceMode.pill.settings', 'Voice mode settings')}
              onClick={(event) =>
                openVoiceModeSettings({
                  chat,
                  anchor: event.currentTarget,
                  reason: null,
                  startAfterAccept: false
                })
              }
            >
              <Settings2 className="size-3.5" />
            </VoicePillButton>
          ) : null}
        </div>
        {snapshot.userCaption || snapshot.assistantCaption || phase === 'hearing' ? (
          <details className="group min-w-0 px-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer truncate py-0.5 focus-visible:outline-ring">
              {snapshot.phase === 'thinking' || snapshot.phase === 'speaking'
                ? snapshot.assistantCaption || snapshot.userCaption
                : snapshot.userCaption || t('components.voiceMode.pill.hearing', 'Hearing you')}
            </summary>
            <div className="scrollbar-sleek max-h-[min(6rem,8cqh)] overflow-y-auto pb-1">
              <VoiceCaption snapshot={snapshot} />
            </div>
          </details>
        ) : null}
      </div>
    </DictationPillShell>
  )
}

/** Why the session ended, for a moment after it did. */
export function VoiceModeEndPill({
  notice,
  chat,
  inline = false,
  floating = false,
  onDismiss
}: {
  notice: VoiceEndNotice
  chat: VoiceChatRef | null
  inline?: boolean
  floating?: boolean
  onDismiss: () => void
}) {
  const t = useTranslate()
  const anchor = useVoicePillAnchor(inline ? null : chat)
  const failed = notice.reason === 'error'
  const message =
    notice.reason === 'error'
      ? voiceErrorMessage(notice.error?.code ?? 'unknown', t)
      : voiceEndMessage(notice.reason, t)
  return (
    <DictationPillShell
      anchor={anchor}
      inline={inline}
      testId="voice-mode-end-pill"
      className={cn(
        inline &&
          !floating &&
          'mx-auto w-full max-w-[27.5rem] min-w-0 rounded-none border-x-0 border-t-0 bg-background shadow-none backdrop-blur-none transition-none starting:translate-y-0 starting:opacity-100',
        floating &&
          'w-full min-w-0 rounded-xl border bg-popover/95 shadow-floating transition-none starting:translate-y-0 starting:opacity-100',
        failed && 'border-destructive/40'
      )}
    >
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {message}
      </span>
      <VoicePillButton
        label={t('components.voiceMode.pill.dismiss', 'Dismiss')}
        onClick={onDismiss}
      >
        <X className="size-3.5" />
      </VoicePillButton>
      {failed ? (
        <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
      ) : (
        <AudioLines aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span aria-hidden className="min-w-0 flex-1 truncate">
        {message}
      </span>
    </DictationPillShell>
  )
}

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DictationGrapes } from '@/components/dictation/DictationGrapes'
import { DictationPillWords } from '@/components/dictation/DictationIndicator'
import type { VoiceModeController, VoiceSessionSnapshot } from '../contracts'

/** Only this re-renders at the level's 20 Hz, not the pill. */
export function VoiceLevelGlyph({
  controller,
  active,
  yieldsWhenNarrow
}: {
  controller: VoiceModeController
  active: boolean
  /** Gives its room to the state label in a pill narrower than 19rem. */
  yieldsWhenNarrow: boolean
}): React.JSX.Element {
  const [level, setLevel] = useState(0)
  useEffect(() => controller.subscribeLevel(setLevel), [controller])
  return (
    <DictationGrapes
      level={level}
      active={active}
      className={yieldsWhenNarrow ? '@max-[19rem]:hidden' : undefined}
    />
  )
}

export function VoicePillButton({
  label,
  pressed,
  onClick,
  children
}: {
  label: string
  pressed?: boolean
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={pressed ? 'secondary' : 'ghost'}
          size="icon-xs"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className="pointer-coarse:size-9"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

/** The words of the moment: the assistant's while it answers, otherwise the user's. */
export function VoiceCaption({
  snapshot
}: {
  snapshot: VoiceSessionSnapshot
}): React.JSX.Element | null {
  const answering = snapshot.phase === 'thinking' || snapshot.phase === 'speaking'
  if (answering && snapshot.assistantCaption) {
    return (
      <DictationPillWords
        committed={snapshot.assistantCaption}
        tentative=""
        speechPending={false}
      />
    )
  }
  if (!snapshot.userCaption && snapshot.phase !== 'hearing') {
    return null
  }
  return (
    <DictationPillWords
      committed={snapshot.userCaptionFinal ? snapshot.userCaption : ''}
      tentative={snapshot.userCaptionFinal ? '' : snapshot.userCaption}
      speechPending={snapshot.phase === 'hearing' && !snapshot.userCaption}
    />
  )
}

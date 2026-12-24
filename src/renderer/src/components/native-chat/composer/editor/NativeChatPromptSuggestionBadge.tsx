import { ChevronsRight } from 'lucide-react'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useTranslate } from '@/i18n/use-translate'
import { useTouchKeyDevice } from '@/lib/phone-layout/phone-layout'
import { keepFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'

/** A clickable Tab key right after the editor's suggestion placeholder.
 *  An invisible copy of the text lays out exactly as the placeholder does, so the key lands where it ends;
 *  the `group/suggestion` wrapper shows it only while that placeholder is showing.
 *  On a touch device there is no Tab key, so the button is the » accept button the Android app has: a
 *  44 px target at the field's top right that does not take focus from the field. */
export function NativeChatPromptSuggestionBadge({
  suggestion,
  onAccept
}: {
  suggestion: string
  onAccept: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const touch = useTouchKeyDevice()
  const label = t('components.native-chat.promptSuggestion.accept', 'Accept suggestion')
  if (touch) {
    return (
      <div
        className="pointer-events-none absolute inset-0 hidden group-has-[p.is-editor-empty:only-child]/suggestion:block"
        data-native-chat-prompt-suggestion-touch=""
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={label}
          title={label}
          // Keeps the field focused (and the keyboard open) while accepting, as a toolbar button does.
          {...keepFocusPressProps}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onAccept}
          className="pointer-events-auto absolute right-0 top-0 inline-flex size-11 cursor-pointer items-center justify-center text-chat-foreground-faint active:opacity-70"
        >
          <ChevronsRight className="size-[18px]" strokeWidth={2} aria-hidden />
        </button>
      </div>
    )
  }
  return (
    <div
      dir="auto"
      className="pointer-events-none absolute inset-x-2 inset-y-1 hidden overflow-hidden text-sm whitespace-break-spaces break-words group-has-[p.is-editor-empty:only-child]/suggestion:block"
    >
      <span className="invisible">{suggestion}</span>
      <button
        type="button"
        // Tab already accepts from the keyboard; the button is for pointer and touch.
        tabIndex={-1}
        aria-label={label}
        title={label}
        className="pointer-events-auto ms-1.5 inline-flex cursor-pointer align-middle opacity-80 hover:opacity-100"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onAccept}
      >
        <ShortcutKeyCombo keys={['Tab']} size="compact" />
      </button>
    </div>
  )
}

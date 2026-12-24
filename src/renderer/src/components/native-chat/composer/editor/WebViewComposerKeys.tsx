import { useState, useEffect, type RefObject } from 'react'
import { ChevronsRight, Keyboard, KeyboardOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { keepFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import type { NativeChatComposerInput } from './native-chat-composer-input'

export function WebViewComposerKeys({
  inputRef,
  disabled,
  hasSuggestion,
  onAccept,
  isComposing
}: {
  inputRef: RefObject<NativeChatComposerInput | null>
  disabled: boolean
  hasSuggestion: boolean
  onAccept: () => void
  isComposing: () => boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    const update = () => setFocused(inputRef.current?.contains?.(document.activeElement) === true)
    update()
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    return () => {
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', update)
    }
  }, [inputRef])
  const keepFocus = {
    ...keepFocusPressProps,
    onPointerDown: (event: React.PointerEvent) => event.preventDefault()
  }
  const label = focused
    ? t('web.composer.hideKeyboard', 'Hide keyboard')
    : t('web.composer.showKeyboard', 'Show keyboard')
  function toggleKeyboard(): void {
    const active = document.activeElement
    if (active instanceof HTMLElement && inputRef.current?.contains?.(active)) {
      active.blur()
    } else {
      inputRef.current?.focus()
    }
  }
  function tab(): void {
    const input = inputRef.current
    if (!input || input.disabled || isComposing()) {
      return
    }
    input.focus()
    const active = document.activeElement
    if (!active || !input.contains?.(active)) {
      return
    }
    // Let the current picker or Markdown list take Tab before inserting a literal tab.
    const key = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      bubbles: true,
      cancelable: true
    })
    if (active.dispatchEvent(key)) {
      input.insertText?.('\t')
    }
  }
  return (
    <div data-web-view-keys="" className="flex shrink-0 items-start gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        {...keepFocus}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={toggleKeyboard}
      >
        {focused ? <KeyboardOff aria-hidden /> : <Keyboard aria-hidden />}
      </Button>
      {hasSuggestion ? (
        <Button
          type="button"
          variant="composer-secondary"
          size="sm"
          {...keepFocus}
          data-native-chat-prompt-suggestion-touch=""
          aria-keyshortcuts="Tab"
          aria-label={t('components.native-chat.promptSuggestion.accept', 'Accept suggestion')}
          onClick={onAccept}
          className="flex-col"
        >
          <ChevronsRight aria-hidden />
          {t('web.composer.tapAccept', 'Tap to accept')}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          {...keepFocus}
          onClick={tab}
        >
          {t('web.composer.tab', 'Tab')}
        </Button>
      )}
    </div>
  )
}

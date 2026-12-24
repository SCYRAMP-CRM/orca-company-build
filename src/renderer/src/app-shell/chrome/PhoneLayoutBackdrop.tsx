import { useTranslate } from '@/i18n/use-translate'

const COMPOSER_SELECTOR = '[data-native-chat-prompt-editor="true"]'

/** The message box among the elements stacked under a point, when the point is on it. */
export function findComposerAmong(elements: readonly Element[]): HTMLElement | null {
  for (const element of elements) {
    const box = element.closest(COMPOSER_SELECTOR)
    if (box instanceof HTMLElement) {
      return box
    }
  }
  return null
}

/**
 * The dimmed area beside an open phone drawer or panel; a tap on it closes the drawer or panel.
 * The exception is the message box of the chat showing through: pressing it does not close the list,
 * it puts the cursor in the box (the soft keyboard opens as it does on a normal press).
 */
export function PhoneLayoutBackdrop({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      className="fixed inset-0 z-[55] border-0 bg-black/40 p-0"
      aria-label={t('phoneLayout.closePanel', 'Close panel')}
      onClick={(event) => {
        const box = findComposerAmong(document.elementsFromPoint(event.clientX, event.clientY))
        if (box) {
          // The attribute sits on the editor itself, the same element other focus-return code focuses.
          box.focus()
          return
        }
        onClose()
      }}
    />
  )
}

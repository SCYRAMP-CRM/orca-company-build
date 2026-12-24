// The keyboard in a list of issues: Up and Down walk the rows, and a shortcut that opens a list hands it
// the keyboard so they do at once.
import type React from 'react'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'

const ROW = '[data-bot-item-open]'
const SIDEBAR = '[data-right-sidebar-panel]'

/** Where the keyboard was before a list took it, usually the chat box. */
let cameFrom: HTMLElement | null = null

/** Gives the keyboard back if it is in the sidebar; false where there is nowhere to give it. */
export function returnBotItemListKeyboard(): boolean {
  const from = cameFrom
  if (typeof document === 'undefined' || !from?.isConnected) {
    return false
  }
  if (!document.activeElement?.closest(SIDEBAR)) {
    return false
  }
  cameFrom = null
  from.focus({ preventScroll: true })
  return true
}

/** Up and Down move between the rows, from a row or from the list itself; other controls keep their
 *  keys. Esc gives the keyboard back to where a shortcut took it from. */
export function handleBotItemListKeys(event: React.KeyboardEvent<HTMLElement>): void {
  const { key, target, currentTarget } = event
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    !(target instanceof HTMLElement) ||
    !currentTarget.contains(target) ||
    isEditableTarget(target)
  ) {
    return
  }
  if (key === 'Escape') {
    if (returnBotItemListKeyboard()) {
      event.preventDefault()
    }
    return
  }
  if (key !== 'ArrowUp' && key !== 'ArrowDown') {
    return
  }
  const rows = [...currentTarget.querySelectorAll<HTMLElement>(ROW)]
  const own = target.closest('[data-bot-item]')?.querySelector<HTMLElement>(ROW)
  if (!own && target !== currentTarget) {
    return
  }
  const down = key === 'ArrowDown'
  const next = own ? rows[rows.indexOf(own) + (down ? 1 : -1)] : rows.at(down ? 0 : -1)
  // Past either end the key scrolls the list, to what is above or below the issues.
  if (next) {
    event.preventDefault()
    next.focus()
    next.scrollIntoView({ block: 'nearest' })
  }
}

/** After a shortcut opens a list: hands it the keyboard once it is drawn, unless the user has moved on. */
export function focusBotItemList(): void {
  if (typeof document === 'undefined') {
    return
  }
  const from = document.activeElement
  if (from instanceof HTMLElement && from !== document.body && !from.closest(SIDEBAR)) {
    cameFrom = from
  }
  let tries = 30
  const attempt = (): void => {
    const now = document.activeElement
    if (now !== from && now !== document.body) {
      return
    }
    const view = document.querySelector<HTMLElement>(
      `${SIDEBAR} :is([data-bot-item-pane], [data-bot-items-scroller])`
    )
    const to = view?.matches('[data-bot-item-pane]') ? view : view?.querySelector<HTMLElement>(ROW)
    if (to) {
      to.focus({ preventScroll: true })
    } else if (tries-- > 0) {
      requestAnimationFrame(attempt)
    } else {
      view?.focus({ preventScroll: true })
    }
  }
  requestAnimationFrame(attempt)
}

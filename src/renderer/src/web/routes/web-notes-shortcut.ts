import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { isNotesShortcut } from './web-notes-model'

/**
 * Alt+N opens the CRM notes from anywhere on the page. Capture phase: terminals and editors swallow
 * keydown on their own textareas. While the notes are open the overlay itself owns Alt+N and Escape,
 * so it can save an unsaved note before it closes.
 */
export function useNotesShortcut(): {
  open: boolean
  setOpen: Dispatch<SetStateAction<boolean>>
} {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || !isNotesShortcut(event)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      setOpen(true)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  return { open, setOpen }
}

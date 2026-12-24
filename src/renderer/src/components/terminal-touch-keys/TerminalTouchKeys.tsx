import { useCallback, useEffect, useRef } from 'react'
import { Keyboard } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useTouchKeyDevice } from '@/lib/phone-layout/phone-layout'
import { keepFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { TERMINAL_TOUCH_KEYS, type TerminalTouchKey } from './terminal-touch-keys-model'
import {
  sendTerminalTouchBytes,
  sendTerminalTouchKey,
  toggleTerminalSoftKeyboard
} from './send-terminal-touch-key'
import { resolveActiveTerminalPane, useActiveTerminalOnScreen } from './terminal-touch-keys-target'
import { useTerminalCtrlLatch } from './use-terminal-ctrl-latch'

const REPEAT_DELAY_MS = 400
const REPEAT_INTERVAL_MS = 70

/**
 * Esc, Tab, Ctrl and arrow keys above the software keyboard for the terminal on screen. Shown by
 * itself on any touch device, in the browser or the installed app; a mouse device never sees it.
 * A key goes down on touch-down without taking focus, so the keyboard stays open.
 */
export function TerminalTouchKeys(): React.JSX.Element | null {
  const touch = useTouchKeyDevice()
  return touch ? <TerminalTouchKeysRow /> : null
}

function TerminalTouchKeysRow(): React.JSX.Element | null {
  const t = useTranslate()
  const onScreen = useActiveTerminalOnScreen()
  const ctrl = useTerminalCtrlLatch((bytes) =>
    sendTerminalTouchBytes(resolveActiveTerminalPane(), bytes)
  )
  const repeat = useRef<(() => void) | null>(null)
  const stopRepeat = useCallback((): void => {
    repeat.current?.()
    repeat.current = null
  }, [])
  useEffect(() => {
    window.addEventListener('blur', stopRepeat)
    document.addEventListener('visibilitychange', stopRepeat)
    return () => {
      stopRepeat()
      window.removeEventListener('blur', stopRepeat)
      document.removeEventListener('visibilitychange', stopRepeat)
    }
  }, [stopRepeat])
  // The terminal going away (tab switch) must not leave Ctrl armed.
  useEffect(() => {
    if (!onScreen) {
      ctrl.clear()
      stopRepeat()
    }
  }, [onScreen, ctrl, stopRepeat])

  if (!onScreen) {
    return null
  }

  const press = (key: TerminalTouchKey): void => {
    sendTerminalTouchKey(resolveActiveTerminalPane(), key.id)
  }
  const down = (key: TerminalTouchKey, event: React.PointerEvent): void => {
    // Keeps focus (and the keyboard) where it is.
    event.preventDefault()
    stopRepeat()
    press(key)
    if (key.repeatable) {
      const delay = window.setTimeout(() => {
        repeat.current = installWindowVisibilityInterval({
          run: () => press(key),
          runOnVisible: () => {},
          intervalMs: REPEAT_INTERVAL_MS
        })
      }, REPEAT_DELAY_MS)
      repeat.current = () => window.clearTimeout(delay)
    }
  }

  return (
    <div
      role="toolbar"
      aria-label={t('terminalTouchKeys.label', 'Terminal keys')}
      data-terminal-touch-keys=""
      className="terminal-touch-keys"
    >
      {TERMINAL_TOUCH_KEYS.slice(0, 2).map((key) => (
        <TouchKeyButton key={key.id} keyDef={key} onDown={down} onUp={stopRepeat} />
      ))}
      <button
        type="button"
        className="terminal-touch-key"
        data-armed={ctrl.armed ? '' : undefined}
        aria-pressed={ctrl.armed}
        aria-label={t('terminalTouchKeys.ctrl', 'Ctrl (applies to the next key)')}
        {...keepFocusPressProps}
        onClick={ctrl.toggle}
      >
        {t('terminalTouchKeys.controlKey', 'Ctrl')}
      </button>
      {TERMINAL_TOUCH_KEYS.slice(2, 6).map((key) => (
        <TouchKeyButton key={key.id} keyDef={key} onDown={down} onUp={stopRepeat} />
      ))}
      <button
        type="button"
        className="terminal-touch-key"
        aria-label={t('terminalTouchKeys.keyboard', 'Show or hide the keyboard')}
        {...keepFocusPressProps}
        onClick={() => toggleTerminalSoftKeyboard(resolveActiveTerminalPane())}
      >
        <Keyboard size={18} aria-hidden />
      </button>
      {TERMINAL_TOUCH_KEYS.slice(6).map((key) => (
        <TouchKeyButton key={key.id} keyDef={key} onDown={down} onUp={stopRepeat} />
      ))}
    </div>
  )
}

function TouchKeyButton({
  keyDef,
  onDown,
  onUp
}: {
  keyDef: TerminalTouchKey
  onDown: (key: TerminalTouchKey, event: React.PointerEvent) => void
  onUp: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      className="terminal-touch-key"
      data-terminal-touch-key={keyDef.id}
      aria-label={keyDef.ariaLabel(t)}
      onPointerDown={(event) => onDown(keyDef, event)}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={onUp}
      {...keepFocusPressProps}
      // A screen reader or keyboard activates with click (detail 0); touch already sent on pointer-down.
      onClick={(event) => {
        if (event.detail === 0) {
          sendTerminalTouchKey(resolveActiveTerminalPane(), keyDef.id)
        }
      }}
    >
      {keyDef.label(t)}
    </button>
  )
}

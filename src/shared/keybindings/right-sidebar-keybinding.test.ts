import { describe, expect, it } from 'vitest'
import { findKeybindingConflicts } from './formatting'
import { keybindingMatchesAction } from './matching'
import { resolveWindowShortcutAction } from './window-shortcut-policy'

const altT = { key: 't', code: 'KeyT', alt: true, meta: false, control: false, shift: false }
const ctrlL = { key: 'l', code: 'KeyL', alt: false, meta: false, control: true, shift: false }

describe('right sidebar shortcuts', () => {
  it('toggles with Alt+T on Windows, where Ctrl+L is the Lead Bot’s issues, in a terminal too', () => {
    expect(resolveWindowShortcutAction(altT, 'win32')).toEqual({ type: 'toggleRightSidebar' })
    expect(resolveWindowShortcutAction(ctrlL, 'win32')).toBeNull()
    for (const terminalShortcutPolicy of ['orca-first', 'terminal-first'] as const) {
      expect(
        keybindingMatchesAction('sidebar.issues.lead', ctrlL, 'win32', undefined, {
          context: 'terminal',
          terminalShortcutPolicy
        })
      ).toBe(true)
    }
    expect(keybindingMatchesAction('sidebar.right.toggle', ctrlL, 'linux')).toBe(true)
  })

  it('leaves Alt+T alone elsewhere, and never gives it to the left sidebar', () => {
    expect(keybindingMatchesAction('sidebar.right.toggle', altT, 'darwin')).toBe(false)
    expect(keybindingMatchesAction('sidebar.right.toggle', altT, 'linux')).toBe(false)
    expect(keybindingMatchesAction('sidebar.left.toggle', altT, 'win32')).toBe(false)
  })

  it('adds no default conflict', () => {
    expect(findKeybindingConflicts('win32')).toEqual([])
  })
})

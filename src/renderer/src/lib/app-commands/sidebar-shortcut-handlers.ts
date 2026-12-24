// The right sidebar's own shortcuts: opening and closing it, and its Issues panel.
import {
  leaveIssuesPanel,
  toggleAllIssues,
  toggleIssueList,
  toggleLeadIssues
} from '@/components/bots/items/issues-panel-state'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { readBotsEnabled } from '@/lib/bot-catalog'
import type { KeybindingActionId } from '../../../../shared/keybindings/types'
import type { AppShortcutState, ShortcutDispatchInput } from './app-command-handlers'

const ISSUES_ACTIONS = ['sidebar.issues.lead', 'sidebar.issues.chat', 'sidebar.issues.all'] as const

/** The Issues shortcuts; true when one ran. A focused terminal or editor never also gets the key.
 *  Ctrl+L is asked for everywhere, so no text box keeps it from the Lead Bot's list. */
export function runIssuesShortcut(
  handlers: Map<KeybindingActionId, () => boolean>,
  matches: (actionId: KeybindingActionId) => boolean,
  matchesOutsideTextBoxes: (actionId: KeybindingActionId) => boolean,
  input: ShortcutDispatchInput
): boolean {
  for (const actionId of ISSUES_ACTIONS) {
    const match = actionId === 'sidebar.issues.lead' ? matches : matchesOutsideTextBoxes
    if (match(actionId) && handlers.get(actionId)?.()) {
      input.stopPropagation?.()
      return true
    }
  }
  return false
}

export function sidebarShortcutHandlers(
  claim: (actionId: KeybindingActionId, run: () => void) => boolean,
  activeView: AppShortcutState['activeView'],
  toggleSidebar: () => void
): [KeybindingActionId, () => boolean][] {
  return [
    [
      'sidebar.issues.lead',
      // Every page: one with no right sidebar draws the list over itself.
      () =>
        readBotsEnabled() ? claim('sidebar.issues.lead', () => void toggleLeadIssues()) : false
    ],
    [
      'sidebar.right.toggle',
      () =>
        canShowRightSidebarForView(activeView)
          ? claim('sidebar.right.toggle', () => {
              // The ordinary sidebar: the Issues panel, if it is up, is left for it first.
              if (!leaveIssuesPanel()) {
                toggleSidebar()
              }
            })
          : false
    ],
    [
      'sidebar.issues.chat',
      () =>
        canShowRightSidebarForView(activeView)
          ? claim('sidebar.issues.chat', () => void toggleIssueList())
          : false
    ],
    [
      'sidebar.issues.all',
      () =>
        canShowRightSidebarForView(activeView)
          ? claim('sidebar.issues.all', () => void toggleAllIssues())
          : false
    ]
  ]
}
